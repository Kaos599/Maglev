---
title: "नोटिफ़िकेशन और बैकग्राउंड में चलना"
description: "स्क्रीन बंद रहने पर डाउनलोड चलते रखें, नोटिफ़िकेशन का रूप चुनें, और नोटिफ़िकेशन व Quick Settings नियंत्रणों का इस्तेमाल करें।"
sidebar:
  order: 20
---

Maglev डाउनलोड को एक फ़ोरग्राउंड सेवा में चलाता है, साथ में एक चलती हुई नोटिफ़िकेशन होती है। ऐप छोड़ने या स्क्रीन बंद करने पर काम जारी रखने के लिए Android को वह नोटिफ़िकेशन चाहिए।

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="Notifications सेटिंग्स: Pause all और Stop Maglev वाले सारांश नोटिस का प्रीव्यू, One summary और One per download का विकल्प, बड़े डाउनलोड के लिए Own notification, Finished-download alerts और Live progress in status bar।" width="540" height="1200" loading="lazy" />
</figure>
## नोटिफ़िकेशन का रूप चुनें

**Settings → Notifications** खोलें:

- **How downloads look in notifications**: **One summary** सब कुछ एक नोटिफ़िकेशन और एक प्रगति पट्टी में रखता है। **One per download** हर डाउनलोड को उसकी अपनी पट्टी देता है, Pause और Cancel के साथ, पाँच तक के लिए।
- **Own notification for big downloads**: One summary इस्तेमाल होने पर 1 GB से बड़े डाउनलोड को अपनी नोटिफ़िकेशन मिलती है।
- **Finished-download alerts**: पूरा होने की ध्वनि और बैनर के लिए Android की नोटिफ़िकेशन सेटिंग्स खोलता है।
- **Live progress in status bar** (Android 16 और बाद): Android की Live Updates सेटिंग्स खोलता है।

स्क्रीन का प्रीव्यू हर विकल्प को वैसा दिखाता है जैसा वह दिखेगा।

## नोटिफ़िकेशन के नियंत्रण

चलती हुई नोटिफ़िकेशन में तीन तक क्रियाएँ होती हैं:

- **Pause all** हर चलते ट्रांसफ़र को रोकता है।
- **Resume all** वे ट्रांसफ़र शुरू करता है जिन्हें Pause all ने रोका था। आपने जिसे खुद पॉज़ किया वह पॉज़ ही रहता है।
- **Stop Boost mode** Boost चलते समय दिखता है।
- **Stop Maglev** बैकग्राउंड काम बंद करता है, जब तक आप ऐप फिर न खोलें।

Quick Settings टाइल एक टैप में वही करता है: कुछ चल रहा हो तो सब पॉज़, पॉज़ हो तो सब रिज़्यूम, या कुछ न चल रहा हो तो Maglev खोलें।

## डाउनलोड चलते रखें

अगर स्क्रीन बंद होने पर डाउनलोड रुक जाएँ:

1. Maglev के लिए नोटिफ़िकेशन की अनुमति दें। उनके बिना Android बैकग्राउंड काम जल्दी रोक सकता है।
2. Android की **Settings → Apps → Maglev → Battery** खोलें और उसे **Unrestricted** पर सेट करें।
3. अगर आपके फ़ोन निर्माता का अपना ऐप-किलर हो, तो उसे [dontkillmyapp.com](https://dontkillmyapp.com) पर देखें।
4. जाँचें कि कोई पॉज़ नियम ट्रांसफ़र को रोके नहीं है (Wi-Fi only, VPN only, बैटरी, शेड्यूल)।

Maglev को Recents से स्वाइप करके हटाने पर चालू डाउनलोड नहीं रुकते। **Stop Maglev** उन्हें रोकता है। पूरी जाँच सूची के लिए [बैकग्राउंड में डाउनलोड रुकना](/maglev/docs/troubleshooting/background) देखें।

## रीस्टार्ट के बाद

**Settings → Adding and finishing** में **Resume after restart** तय करता है कि फ़ोन रीस्टार्ट होने के बाद Maglev डाउनलोड फिर शुरू करे या नहीं। **Close when done** Maglev को सब कुछ पूरा होने पर अपने आप बंद होने देता है।
