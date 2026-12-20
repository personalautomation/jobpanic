package io.github.personalautomation.jobpanic

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/**
 * «Открыть форму ↗» of the app's pages, when this app is installed (`jobpanic://fill?id=<analysis>&url=<form>`; without
 * it Chrome opens the form itself): the analysis is kept for ✍, which then knows the vacancy for certain, and the form
 * is opened in Chrome, where the service fills it in.
 */
class FillLinkActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val data = intent.data
        val id = data?.getQueryParameter("id")
        val url = data?.getQueryParameter("url")
        if (id != null && url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
            Laptop.prefs(this).edit().putString("prep", id).putString("prepUrl", url).putLong("prepAt", System.currentTimeMillis()).apply()
            val view = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                startActivity(Intent(view).setPackage(CHROME))
            } catch (e: Exception) {
                startActivity(view)
            }
        }
        finish()
    }

    companion object {
        const val CHROME = "com.android.chrome"
    }
}
