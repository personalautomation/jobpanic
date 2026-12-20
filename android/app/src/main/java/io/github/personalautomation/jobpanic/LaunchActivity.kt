package io.github.personalautomation.jobpanic

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import kotlin.concurrent.thread

/**
 * The icon (docs/android.md): Tailscale and the laptop checked first, so the phone never shows "cannot connect to the
 * site"; then the app's own pages, the web app installed from the companion (`/app/`), opened as they are.
 */
class LaunchActivity : Activity() {
    private lateinit var box: LinearLayout
    private var asking = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(48, 160, 48, 48)
        }
        setContentView(box)
    }

    override fun onResume() {
        super.onResume()
        // Back from another app while the address is typed: it stays.
        if (asking) return
        if (Laptop.url(this).isEmpty()) askAddress() else check()
    }

    private fun text(s: String) = TextView(this).apply { text = s; textSize = 17f; setPadding(0, 0, 0, 32) }
    private fun button(label: String, onClick: () -> Unit) = Button(this).apply { text = label; setOnClickListener { onClick() } }

    private fun show(vararg views: View) {
        box.removeAllViews()
        views.forEach(box::addView)
    }

    private fun askAddress() {
        val input = EditText(this).apply { hint = "https://…ts.net:7878"; setText(Laptop.url(this@LaunchActivity)); isSingleLine = true }
        asking = true
        show(text(getString(R.string.address)), input, button(getString(R.string.save)) {
            val url = input.text.toString().trim()
            if (!Regex("^https://[^/\\s]+$").matches(url.trimEnd('/'))) return@button input.setError("https://…ts.net:7878")
            Laptop.setUrl(this, url)
            asking = false
            check()
        })
    }

    private fun check() {
        show(text(getString(R.string.checking)))
        thread {
            val reach = Laptop.reach(this)
            runOnUiThread { if (!isFinishing) shown(reach) }
        }
    }

    private fun shown(reach: Laptop.Reach) {
        val again = button(getString(R.string.try_again)) { check() }
        val address = button(getString(R.string.address)) { askAddress() }
        when (reach) {
            Laptop.Reach.OK -> open()
            Laptop.Reach.NO_VPN -> show(text(getString(R.string.no_vpn)), button(getString(R.string.open_tailscale)) {
                packageManager.getLaunchIntentForPackage("com.tailscale.ipn")?.let(::startActivity)
            }, again)
            Laptop.Reach.SILENT -> show(text(getString(R.string.laptop_silent)), again, address)
            Laptop.Reach.COMPANION_OFF -> show(text(getString(R.string.companion_off)), again)
        }
    }

    /** The web app (Chrome hands its address to the app installed for it); a word when the form filling is off. */
    private fun open() {
        if (!serviceOn()) {
            show(text(getString(R.string.service_off)), button(getString(R.string.service_settings)) {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }, button(getString(R.string.open_app)) { openApp() })
            return
        }
        openApp()
    }

    private fun openApp() {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Laptop.url(this) + "/app/dashboard.html")))
            finish()
        } catch (e: Exception) {
            Toast.makeText(this, getString(R.string.no_chrome), Toast.LENGTH_LONG).show()
        }
    }

    private fun serviceOn(): Boolean {
        val on = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        val me = ComponentName(this, FillService::class.java)
        return on.split(':').any { ComponentName.unflattenFromString(it) == me }
    }
}
