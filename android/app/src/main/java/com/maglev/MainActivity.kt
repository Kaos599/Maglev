package com.maglev

import android.content.Intent
import android.os.Build
import android.os.Bundle

import androidx.activity.OnBackPressedCallback

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {
  /**
   * The last stop before Android leaves the app. React adds its own back callback in super.onCreate,
   * after this one, so the dispatcher calls this last: a JS BackHandler first, then whatever the
   * navigation host registers, then leaving the app. On Android 11 and below that means moving the
   * task to the back instead of finishing the activity, as Android 12 does by itself.
   */
  private val leaveApp = object : OnBackPressedCallback(Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
    override fun handleOnBackPressed() {
      if (!moveTaskToBack(false)) {
        // Not a root activity: run the dispatcher's own fallback, which finishes it.
        isEnabled = false
        onBackPressedDispatcher.onBackPressed()
        isEnabled = true
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    MaglevShareIntent.rewrite(intent)
    super.onNewIntent(intent)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    MaglevShareIntent.rewrite(intent)
    // Must be added before super.onCreate, which adds React's callback above it: callbacks run last in, first out.
    onBackPressedDispatcher.addCallback(this, leaveApp)
    // The activity starts in Theme.Maglev.Splash (the manifest), which draws the splash mark as the
    // window background. Switch to AppTheme before the window is built, or that drawable stays the
    // window background for the activity's whole life. The launch splash is the system's starting
    // window, drawn from the manifest theme before this runs, so it still shows.
    setTheme(R.style.AppTheme)
    // Passing null lets Android restore the view tree on its own.
    super.onCreate(null)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
