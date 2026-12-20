package io.github.personalautomation.jobpanic

import android.accessibilityservice.AccessibilityService
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread
import kotlin.math.abs

/**
 * ✍ over Chrome (docs/android.md, the user's decision, 2026-12-20): a tap fills the form on the page in with the
 * answers the laptop prepared for its vacancy (`/form-preps/list`), through what Chrome shows to accessibility.
 * Nothing is pressed that sends: only the fields and the options of the questions. A long press sends the page's
 * nodes to the companion (`/android/dump`), to see why a field was missed.
 */
class FillService : AccessibilityService() {
    private val main = Handler(Looper.getMainLooper())
    private var bubble: TextView? = null
    private var shown = false
    private var busy = false

    override fun onServiceConnected() {
        val wm = getSystemService(WindowManager::class.java)
        val size = (52 * resources.displayMetrics.density).toInt()
        val params = WindowManager.LayoutParams(
            size, size,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.END or Gravity.TOP
            y = resources.displayMetrics.heightPixels / 3
        }
        val view = TextView(this).apply {
            text = "✍"
            textSize = 22f
            gravity = Gravity.CENTER
            setTextColor(0xFFFFFFFF.toInt())
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0xE01F2937.toInt()) }
            elevation = 8f
        }
        // Dragged up and down; a tap fills, a long press sends the page.
        var downY = 0f
        var startY = 0
        var moved = false
        val long = Runnable { if (!moved) dump() }
        view.setOnTouchListener { _, e ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> { downY = e.rawY; startY = params.y; moved = false; main.postDelayed(long, 700) }
                MotionEvent.ACTION_MOVE -> if (abs(e.rawY - downY) > 12) {
                    moved = true
                    main.removeCallbacks(long)
                    params.y = startY + (e.rawY - downY).toInt()
                    wm.updateViewLayout(view, params)
                }
                MotionEvent.ACTION_CANCEL -> main.removeCallbacks(long)
                MotionEvent.ACTION_UP -> {
                    val tap = !moved && e.eventTime - e.downTime < 700
                    main.removeCallbacks(long)
                    if (tap) fill()
                }
            }
            true
        }
        view.visibility = android.view.View.GONE
        wm.addView(view, params)
        bubble = view
    }

    /** Shown while Chrome is in front (a form opened from the app is there, a tab or a custom tab); hidden otherwise. */
    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        val pkg = rootInActiveWindow?.packageName?.toString() ?: return
        if (pkg == packageName || pkg == "com.android.systemui") return
        val chrome = pkg == FillLinkActivity.CHROME
        if (chrome != shown) {
            shown = chrome
            bubble?.visibility = if (chrome) android.view.View.VISIBLE else android.view.View.GONE
        }
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        bubble?.let { getSystemService(WindowManager::class.java).removeView(it) }
        bubble = null
        super.onDestroy()
    }

    private fun say(text: String) {
        main.post { Toast.makeText(this, text, Toast.LENGTH_LONG).show() }
    }

    /** Chrome's window in front, and its page (the web content's own node, without the toolbar). */
    private fun page(): Pair<AccessibilityNodeInfo, AccessibilityNodeInfo>? {
        val root = rootInActiveWindow ?: return null
        if (root.packageName != FillLinkActivity.CHROME) return null
        return root to (find(root) { it.className == "android.webkit.WebView" } ?: root)
    }

    private fun find(n: AccessibilityNodeInfo, test: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo? {
        if (test(n)) return n
        for (i in 0 until n.childCount) n.getChild(i)?.let { c -> find(c, test)?.let { return it } }
        return null
    }

    /** The page's nodes in document order, as `Item`s with the nodes to act on. */
    private fun nodes(n: AccessibilityNodeInfo, out: MutableList<Pair<Item, AccessibilityNodeInfo>>) {
        val text = n.text?.toString() ?: n.contentDescription?.toString() ?: ""
        val hint = listOfNotNull(n.hintText?.toString(), n.contentDescription?.toString().takeIf { n.text != null }).joinToString(" ")
        if (text.isNotBlank() || hint.isNotBlank() || n.isEditable || n.isCheckable)
            out += Item(n.className?.toString() ?: "", text, hint, n.isEditable, n.isCheckable, n.isChecked, n.isClickable, n.isShowingHintText) to n
        for (i in 0 until n.childCount) n.getChild(i)?.let { nodes(it, out) }
    }

    /** The host Chrome's address bar shows (a tab's or a custom tab's), without its scheme and path. */
    private fun host(root: AccessibilityNodeInfo): String {
        val bar = root.findAccessibilityNodeInfosByViewId("com.android.chrome:id/url_bar").firstOrNull()?.text?.toString() ?: return ""
        return bar.substringAfter("://").substringBefore('/').removePrefix("www.").lowercase()
    }

    private fun hostOf(url: String?) = url?.substringAfter("://")?.substringBefore('/')?.removePrefix("www.")?.lowercase() ?: ""

    /**
     * The prepared form of this page, pessimistic (docs/android.md): of the vacancies with a form on this host, only one
     * whose questions are mostly on the page (`covers`: a shared ATS host, Lever's, Greenhouse's, serves many companies);
     * the one «Открыть форму ↗» opened in the last 6 hours first, else the only one. Otherwise none: the user is asked.
     */
    private fun prepOf(preps: JSONArray, host: String, items: List<Item>): JSONObject? {
        val all = (0 until preps.length()).map { preps.getJSONObject(it) }.filter { it.optString("status") == "ready" && it.has("fields") }
        val fit = all.filter { p ->
            (host.isEmpty() || listOf(p.optString("formUrl"), p.optString("startUrl")).any { hostOf(it) == host }) && covers(items, fieldsOf(p))
        }
        val prefs = Laptop.prefs(this)
        val opened = prefs.getString("prep", null)?.takeIf { System.currentTimeMillis() - prefs.getLong("prepAt", 0) < 6 * 3600_000 }
        fit.firstOrNull { it.optString("id") == opened || it.optString("sessionId") == opened }?.let { return it }
        val ids = fit.map { it.optString("sessionId").ifEmpty { it.optString("id") } }.distinct()
        return if (ids.size == 1) fit.maxByOrNull { it.optString("at") } else null
    }

    private fun fieldsOf(prep: JSONObject): List<Field> {
        val arr = prep.getJSONArray("fields")
        return (0 until arr.length()).map { i ->
            val f = arr.getJSONObject(i)
            val answer: Any? = when (val a = f.opt("answer")) {
                is JSONArray -> (0 until a.length()).map { a.getString(it) }
                is String, is Boolean -> a
                else -> null
            }
            val options = f.optJSONArray("options")?.let { o -> (0 until o.length()).map { o.getString(it) } } ?: emptyList()
            Field(f.optString("question"), f.optString("type"), answer, options, f.optBoolean("required"))
        }
    }

    private fun fill() {
        if (busy) return
        val (root, web) = page() ?: return
        busy = true
        thread {
            try {
                val (code, body) = try {
                    Laptop.call(this, "/form-preps/list", "{}")
                } catch (e: Exception) {
                    return@thread say(getString(R.string.no_connection, e.message ?: e.javaClass.simpleName))
                }
                if (code != 200) return@thread say(getString(R.string.no_connection, "HTTP $code"))
                val found = mutableListOf<Pair<Item, AccessibilityNodeInfo>>()
                nodes(web, found)
                val items = found.map { it.first }
                val prep = prepOf(JSONObject(body).getJSONArray("preps"), host(root), items) ?: return@thread say(getString(R.string.which_form))
                val plan = plan(items, fieldsOf(prep))
                if (plan.done == 0 && plan.actions.isEmpty()) return@thread say(getString(R.string.nothing_found))
                for (a in plan.actions) {
                    val node = found[a.index].second
                    when (a) {
                        is Action.SetText -> {
                            val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, a.value) }
                            if (!node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                                node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                                node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                            }
                        }
                        is Action.Click -> node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                    }
                    Thread.sleep(120) // a page re-renders after each change
                }
                val left = if (plan.yourself.isEmpty()) "" else " " + getString(R.string.yourself, plan.yourself.joinToString("; ") { it.take(50) })
                say(getString(R.string.filled, plan.done, plan.total) + left)
            } catch (e: Exception) {
                // An exception left in a thread ends the process, the service with it.
                say(getString(R.string.failed, e.message ?: e.javaClass.simpleName))
            } finally {
                busy = false
            }
        }
    }

    /** The page's nodes to the companion: what Chrome shows, to see why a field was missed. Nothing is filled. */
    private fun dump() {
        val (root, web) = page() ?: return
        thread {
            try {
                val found = mutableListOf<Pair<Item, AccessibilityNodeInfo>>()
                nodes(web, found)
                val items = JSONArray(found.map { (i, _) ->
                    JSONObject().put("cls", i.cls).put("text", i.text).put("hint", i.hint).put("editable", i.editable)
                        .put("checkable", i.checkable).put("checked", i.checked).put("clickable", i.clickable).put("showingHint", i.showingHint)
                })
                Laptop.call(this, "/android/dump", JSONObject().put("host", host(root)).put("items", items).toString())
                say(getString(R.string.dumped))
            } catch (e: Exception) {
                say(getString(R.string.no_connection, e.message ?: e.javaClass.simpleName))
            }
        }
    }
}
