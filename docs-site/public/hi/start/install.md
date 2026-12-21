# Android पर Maglev इंस्टॉल करें

_Android 7.0 या उससे नए पर एक मिनट से कम में Maglev इंस्टॉल करें, अपने फ़ोन के आर्किटेक्चर के लिए सही APK चुनें, साइनिंग कुंजी की जाँच करें और अपडेट रहें।_

**छोटा जवाब:** Maglev-v1.7-universal.apk डाउनलोड करें (यह किसी भी Android 7.0+ फ़ोन पर चलता है), उसे खोलें और **Install** पर टैप करें। फ्री, ओपन सोर्स, और कोई अकाउंट ज़रूरी नहीं।

## 4 चरणों में इंस्टॉल करें

1. [Maglev डाउनलोड पेज](https://harshdayal.dev/maglev#install) या [GitHub पर नवीनतम रिलीज़](https://github.com/Kaos599/Maglev/releases/latest) खोलें।
2. अपने फ़ोन के लिए सुझाया गया APK डाउनलोड करें (ज़्यादातर फ़ोन `arm64-v8a` इस्तेमाल करते हैं; अगर पता न हो तो `universal` चुनें)।
3. डाउनलोड की गई फ़ाइल खोलें और **Install** पर टैप करें। अगर Android पूछे, तो अपने ब्राउज़र या फ़ाइल मैनेजर को उस स्रोत से ऐप इंस्टॉल करने दें।
4. **Maglev** खोलें और नोटिफ़िकेशन की अनुमति देने तथा डाउनलोड फ़ोल्डर चुनने के लिए पहली बार खुलने वाली स्क्रीनें पूरी करें।

## सिर्फ़ आधिकारिक स्रोतों पर भरोसा करें

Maglev को सिर्फ़ [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) या [harshdayal.dev/maglev](https://harshdayal.dev/maglev) से इंस्टॉल करें।

Maglev फ़ोन, टैबलेट, Chromebook और एमुलेटर के लिए एक Android ऐप है, जो Android 7.0 और बाद के संस्करणों पर चलता है। Android ऐप ही एकमात्र आधिकारिक Maglev है।

## अपडेट

नई रिलीज़ इंस्टॉल करने के लिए Maglev के अंदर **Settings → Updates → Check for updates** खोलें। वीडियो सपोर्ट (yt-dlp) Wi-Fi पर अलग से **Settings → Video sites** के तहत अपडेट होता है।

## उन्नत विकल्प

  ### मुझे कौन-सी APK फ़ाइल चुननी चाहिए? (छोटे डाउनलोड)

GitHub पर हर रिलीज़ में चार फ़ाइलें होती हैं। मौजूदा संस्करण: **1.7**।

        फ़ाइल
        इसके लिए चुनें

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Obtainium से ऑटो-अपडेट

अगर आप Obtainium इस्तेमाल करते हैं, तो रिलीज़ अपने आप ट्रैक करने के लिए यह रिपॉज़िटरी URL जोड़ें:

  ```
https://github.com/Kaos599/Maglev
```

  ### जाँचें कि फ़ाइल असली है (SHA-256 फ़िंगरप्रिंट)

हर आधिकारिक Maglev APK एक ही सर्टिफ़िकेट से साइन होता है। इसका SHA-256 फ़िंगरप्रिंट यह है:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

आप GitHub रिलीज़ पेज पर SHA256SUMS से फ़ाइल हैश की तुलना भी कर सकते हैं, या apksigner verify --print-certs &lt;file.apk&gt; चला सकते हैं।
