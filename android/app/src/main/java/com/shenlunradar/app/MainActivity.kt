package com.shenlunradar.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import java.util.Locale

class MainActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var errorView: LinearLayout
    private lateinit var errorText: TextView
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    private val prefsName = "shenlun_radar_prefs"
    private val keyServerUrl = "server_url"
    private val defaultUrl = "http://10.0.2.2:3680" // Android emulator host; change to LAN IP or cloud URL on real phone

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        window.statusBarColor = Color.parseColor("#B91C1C")

        tts = TextToSpeech(this, this)

        webView = findViewById(R.id.webView)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        errorView = findViewById(R.id.errorView)
        errorText = findViewById(R.id.errorText)

        findViewById<Button>(R.id.btnRetry).setOnClickListener { loadConfiguredUrl() }
        findViewById<Button>(R.id.btnConfigUrl).setOnClickListener { showServerUrlDialog() }
        findViewById<View>(R.id.btnSettingsFab).setOnClickListener { showServerUrlDialog() }

        swipeRefresh.setColorSchemeColors(Color.parseColor("#B91C1C"))
        swipeRefresh.setOnRefreshListener {
            webView.reload()
        }

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                swipeRefresh.isRefreshing = false
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    swipeRefresh.isRefreshing = false
                    webView.visibility = View.GONE
                    errorView.visibility = View.VISIBLE
                    errorText.text = "无法连接到申论雷达服务器：${getServerUrl()}\n请确认电脑/云端服务已启动，并点击下方按钮配置正确地址。"
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

        loadConfiguredUrl()
    }

    private fun getServerUrl(): String {
        val prefs = getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        return prefs.getString(keyServerUrl, defaultUrl) ?: defaultUrl
    }

    private fun saveServerUrl(url: String) {
        val clean = url.trim().removeSuffix("/")
        getSharedPreferences(prefsName, Context.MODE_PRIVATE)
            .edit()
            .putString(keyServerUrl, clean)
            .apply()
    }

    private fun loadConfiguredUrl() {
        errorView.visibility = View.GONE
        webView.visibility = View.VISIBLE
        swipeRefresh.isRefreshing = true
        webView.loadUrl(getServerUrl())
    }

    private fun showServerUrlDialog() {
        val input = EditText(this)
        input.setText(getServerUrl())
        input.hint = "例如 http://192.168.1.100:3680 或云端域名"
        input.setPadding(48, 32, 48, 32)

        AlertDialog.Builder(this)
            .setTitle("配置申论雷达同步服务器")
            .setMessage("填你电脑同 Wi-Fi 局域网地址或云端部署域名，安卓 App 与苹果浏览器将共用同一份同步数据：")
            .setView(input)
            .setPositiveButton("保存并连接") { _, _ ->
                val v = input.text.toString().trim()
                if (v.startsWith("http://") || v.startsWith("https://")) {
                    saveServerUrl(v)
                    loadConfiguredUrl()
                }
            }
            .setNegativeButton("取消", null)
            .show()
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val res = tts?.setLanguage(Locale.SIMPLIFIED_CHINESE)
            ttsReady = res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun speak(text: String) {
            if (ttsReady) {
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "shenlun_tts")
            }
        }

        @JavascriptInterface
        fun stopSpeak() {
            tts?.stop()
        }
    }

    override fun onDestroy() {
        tts?.stop()
        tts?.shutdown()
        super.onDestroy()
    }
}
