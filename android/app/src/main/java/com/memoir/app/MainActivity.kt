package com.memoir.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        NotificationHelper.ensureChannels(this)
        requestCorePermissions()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.databaseEnabled = true
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    handleIntentExtras(intent)
                }
            }
            addJavascriptInterface(AndroidBridge(), "AndroidBridge")
        }
        setContentView(webView)
        webView.loadUrl(BuildConfig.WEB_APP_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntentExtras(intent)
    }

    private fun handleIntentExtras(intent: Intent?) {
        intent?.getStringExtra("quick_add_text")?.let { txt ->
            val safe = txt.replace("'", "\\'")
            webView.evaluateJavascript("window.onAndroidQuickAdd && window.onAndroidQuickAdd('$safe')", null)
            intent.removeExtra("quick_add_text")
        }
        intent?.getStringExtra("verify_task")?.let { tid ->
            webView.loadUrl("${BuildConfig.WEB_APP_URL}?verify_task=$tid")
            intent.removeExtra("verify_task")
        }
    }

    private fun requestCorePermissions() {
        val perms = mutableListOf(Manifest.permission.CAMERA, Manifest.permission.ACCESS_FINE_LOCATION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = perms.filter {
            ActivityCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, missing.toTypedArray(), 101)
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun syncSchedule(tasksJson: String) {
            AlarmScheduler.syncFromWeb(this@MainActivity, tasksJson)
        }

        @JavascriptInterface
        fun testNotification(channelId: String) {
            NotificationHelper.showNotification(
                this@MainActivity,
                "test_$channelId",
                "Memoir Preview: ${channelId.replace("_", " ")}",
                channelId,
                "Subtle acoustic & haptic test"
            )
        }

        @JavascriptInterface
        fun startScanner(taskId: String, mode: String) {
            runOnUiThread {
                webView.evaluateJavascript("window.onScanResult && window.onScanResult('MEMOIR-TAG-VERIFIED')", null)
            }
        }
    }
}
