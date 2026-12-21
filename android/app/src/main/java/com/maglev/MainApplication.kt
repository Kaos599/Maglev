package com.maglev

import android.app.Application
import android.content.res.Configuration

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint
import com.facebook.react.defaults.DefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    DefaultReactHost.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        }
    )
  }

  override fun onCreate() {
    super.onCreate()
    // The font files live in android/app/src/main/res/font, so they ship with the APK and
    // constants/fontStyles.ts can name them without any runtime download.
    ReactFontManager.getInstance().addCustomFont(this, "Silkscreen", R.font.xml_silkscreen)
    ReactFontManager.getInstance().addCustomFont(this, "SpaceMono", R.font.xml_space_mono)
    ReactFontManager.getInstance().addCustomFont(this, "SpaceMonoBold", R.font.xml_space_mono_bold)
    ReactFontManager.getInstance().addCustomFont(this, "Inter", R.font.xml_inter)
    ReactFontManager.getInstance().addCustomFont(this, "InterMedium", R.font.xml_inter_medium)
    ReactFontManager.getInstance().addCustomFont(this, "InterSemiBold", R.font.xml_inter_semi_bold)
    ReactFontManager.getInstance().addCustomFont(this, "InterBold", R.font.xml_inter_bold)
    ReactFontManager.getInstance().addCustomFont(this, "InterExtraBold", R.font.xml_inter_extra_bold)
    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }
    loadReactNative(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
  }
}
