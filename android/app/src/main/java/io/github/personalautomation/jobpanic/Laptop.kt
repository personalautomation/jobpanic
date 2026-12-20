package io.github.personalautomation.jobpanic

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.net.HttpURLConnection
import java.net.URL

/** The companion on the laptop, reached through Tailscale (docs/mobile.md, docs/android.md). */
object Laptop {
    private const val PREFS = "jobpanic"

    fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Its address, as the user saved it; at first the one build.sh found (`tailscale status`). */
    fun url(ctx: Context): String = (prefs(ctx).getString("url", null) ?: BuildConfig.COMPANION_URL).trimEnd('/')

    fun setUrl(ctx: Context, url: String) = prefs(ctx).edit().putString("url", url.trim().trimEnd('/')).apply()

    /** The answer's status and text; throws when there is none (no connection, not in time). */
    fun call(ctx: Context, path: String, body: String? = null, timeoutMs: Int = 15_000): Pair<Int, String> {
        val c = URL(url(ctx) + path).openConnection() as HttpURLConnection
        c.connectTimeout = timeoutMs
        c.readTimeout = timeoutMs
        c.setRequestProperty("x-jobpanic-lang", if (ctx.resources.configuration.locales[0].language == "ru") "ru" else "en")
        if (body != null) {
            c.requestMethod = "POST"
            c.doOutput = true
            c.setRequestProperty("content-type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        val code = c.responseCode
        val text = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
        return code to text
    }

    enum class Reach { OK, NO_VPN, SILENT, COMPANION_OFF }

    /**
     * Why the laptop cannot be reached, as the app's pages and its service worker say it (lib/companion.ts): no VPN on
     * the phone; the laptop silent; `tailscale serve` answering 502 for a companion that is off.
     */
    fun reach(ctx: Context): Reach {
        val cm = ctx.getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION")
        val vpn = cm.allNetworks.any { cm.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true }
        if (!vpn) return Reach.NO_VPN
        return try {
            if (call(ctx, "/health", timeoutMs = 8000).first == 502) Reach.COMPANION_OFF else Reach.OK
        } catch (e: Exception) {
            Reach.SILENT
        }
    }
}
