package io.github.vitorbizarra.perai_anota

import android.content.Context
import android.graphics.Color
import android.net.wifi.WifiManager
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /**
   * Android drops multicast packets unless an app holds this lock, and those
   * packets are how the app finds the computers it syncs with (mDNS).
   */
  private var multicastLock: WifiManager.MulticastLock? = null

  override fun onResume() {
    super.onResume()
    val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    multicastLock = wifi.createMulticastLock("perai-anota-sync").apply {
      setReferenceCounted(false)
      acquire()
    }
  }

  override fun onPause() {
    multicastLock?.release()
    multicastLock = null
    super.onPause()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Edge to edge, the page would sit under the status bar, the navigation
    // bar and the keyboard. Keep it clear of them: the webview shrinks while
    // the keyboard is open, so the line being typed stays in view.
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(SystemBars(), "PeraiAnotaSystemBars")
  }

  /**
   * Lets the page paint the strips behind the status and navigation bars
   * (the padding above) in its own background, with icons that read on it,
   * so they follow the app's theme rather than the device's.
   */
  inner class SystemBars {
    @JavascriptInterface
    fun paint(color: String, light: Boolean) {
      val parsed = try {
        Color.parseColor(color)
      } catch (error: IllegalArgumentException) {
        return
      }
      runOnUiThread {
        findViewById<View>(android.R.id.content).setBackgroundColor(parsed)
        WindowCompat.getInsetsController(window, window.decorView).run {
          isAppearanceLightStatusBars = light
          isAppearanceLightNavigationBars = light
        }
      }
    }
  }
}
