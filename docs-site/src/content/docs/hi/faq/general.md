---
title: "Android के लिए Maglev के बारे में आम सवाल"
description: "Maglev की कीमत, सुरक्षा, विज्ञापन, ओपन सोर्स कोड, समर्थित Android संस्करण, iPhone उपलब्धता, ऐप अपडेट और नए फ़ोन पर जाने के जवाब।"
sidebar:
  order: 1
---

## क्या Maglev फ्री है? क्या विज्ञापन या ट्रैकिंग है?

Maglev GPL-3.0 के तहत फ्री (स्वतंत्र) और ओपन सोर्स है। Maglev में कोई विज्ञापन, कोई एनालिटिक्स नहीं, और कोई अकाउंट ज़रूरी नहीं।

## क्या Maglev का iPhone संस्करण है?

Maglev फ़ोन, टैबलेट, Chromebook और एमुलेटर के लिए एक Android ऐप है, जो Android 7.0 और बाद के संस्करणों पर चलता है। Android ऐप ही एकमात्र आधिकारिक Maglev है।

## Maglev किन Android संस्करणों को सपोर्ट करता है?

Maglev Android 7.0 या उससे नए पर चलता है।

## मुझे कौन-सी APK फ़ाइल डाउनलोड करनी चाहिए?

ज़्यादातर आधुनिक फ़ोन `arm64-v8a` इस्तेमाल करते हैं। पुराने 32-बिट फ़ोन `armeabi-v7a`, Chromebook और एमुलेटर `x86_64` इस्तेमाल करते हैं, और `universal` किसी भी Android डिवाइस पर चलता है। [Maglev इंस्टॉल करें](/maglev/docs/start/install) देखें।

## क्या Maglev इंस्टॉल करना सुरक्षित है?

Maglev GitHub पर ओपन सोर्स है और हर आधिकारिक APK एक ही सर्टिफ़िकेट से साइन होता है, इसलिए आप [Maglev इंस्टॉल करें](/maglev/docs/start/install) पर उसका SHA-256 फ़िंगरप्रिंट और `SHA256SUMS` जाँच सकते हैं।

## क्या मैं अपना Maglev सेटअप नए फ़ोन पर ले जा सकता हूँ?

Maglev में **Settings → Backup and restore** है, जिससे आप अपनी सेटिंग्स एक्सपोर्ट करके नए फ़ोन पर ले जा सकते हैं। API कुंजियाँ कभी बैकअप में शामिल नहीं होतीं।

## Maglev दूसरे डाउनलोडर से कैसे अलग है?

Maglev की तुलना दूसरे Android डाउनलोडर से आमने-सामने [harshdayal.dev/maglev/compare](https://harshdayal.dev/maglev/compare) पर करें।

## मैं Maglev को कैसे सपोर्ट करूँ?

GitHub पर प्रोजेक्ट को स्टार करें, साफ़-सुथरी बग रिपोर्ट भेजें, या [harshdayal.dev/maglev/sponsor](https://harshdayal.dev/maglev/sponsor) पर जाएँ।
