---
title: "अनुमतियाँ और पहली बार खोलना"
description: "जानें कि Android पर Maglev की पहली बार खुलने पर अनुमति स्क्रीन क्या माँगती हैं, हर एक को अनुमति देने या छोड़ने पर क्या होता है, और बाद में उन्हें कहाँ बदलें।"
sidebar:
  order: 2
---

जब आप Maglev पहली बार खोलते हैं, तो कुछ छोटी स्क्रीनें नोटिफ़िकेशन, डाउनलोड फ़ोल्डर, बैकग्राउंड में चलना और मोबाइल डेटा सेट करती हैं। आप हर एक चीज़ मान सकते हैं या आगे बढ़ सकते हैं, और हर चुनाव बाद में बदला जा सकता है।

## चरण, क्रम से

1. **Welcome.** **Get started** अगले चरण पर ले जाता है। **Skip setup** सेटअप तुरंत पूरा करता है और डिफ़ॉल्ट सेटिंग्स रखता है।

2. **Notifications** (सिर्फ़ Android 13 और नए पर)। Maglev डाउनलोड पूरा होने पर सूचना दिखाने और उसकी प्रगति दिखाने की अनुमति माँगता है। **Allow** Android की नोटिफ़िकेशन माँग खोलता है। **Not now** इसे छोड़कर आगे बढ़ता है। Android 12 और उससे पुराने पर यह चरण नहीं दिखता, क्योंकि उन संस्करणों में माँगने के लिए कोई नोटिफ़िकेशन अनुमति नहीं है।

3. **Download folder.** स्क्रीन दिखाती है कि पूरी हुई फ़ाइलें कहाँ जाती हैं, डिफ़ॉल्ट रूप से `Download/Maglev`। **Use this folder** इसे बनाए रखता है। **Choose another…** Android का फ़ोल्डर चुनने वाला खोलता है। **Skip** मौजूदा फ़ोल्डर रखता है। Android 10 और उससे पुराने पर **Use this folder** स्टोरेज एक्सेस भी माँगता है, क्योंकि सार्वजनिक फ़ोल्डर में सेव करने के लिए यह ज़रूरी है। अगर आप मना करें, तो यह चरण चेतावनी दिखाता है और खुला रहता है। अगर चुने गए फ़ोल्डर में सीधे लिखा नहीं जा सकता, तो फ़ाइल पूरी होने पर Maglev हर फ़ाइल उसमें कॉपी करता है, और स्क्रीन यह बताती है।

4. **Keep running.** Android बैटरी बचाने के लिए डाउनलोड रोक सकता है। **Allow** Android की बैटरी सेटिंग्स इस अनुरोध के साथ खोलता है कि Maglev को छूट मिले, ताकि डाउनलोड बैकग्राउंड में चलते रहें। **Skip** सेटिंग जैसी है वैसी ही रहने देता है।

5. **Mobile data.** **Wi-Fi only** या **Wi-Fi and mobile data** चुनें, फिर **Continue** पर टैप करें। शुरू में **Wi-Fi and mobile data** चुना रहता है। **Wi-Fi only** डाउनलोड को Wi-Fi पर होने तक रोकता है। **Continue** चुनाव सेव करता है और सेटअप पूरा करता है।

## स्क्रीन कैसी दिखती हैं

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="पहली बार खुलने पर: Download almost any link, साथ में Get started और Skip setup।" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="नोटिफ़िकेशन चरण: Know when it is done, साथ में Allow और Not now।" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="डाउनलोड फ़ोल्डर चरण: Download/Maglev, साथ में Use this folder, Choose another… और Skip।" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="बैकग्राउंड में चलते रहने का चरण: Keep running, साथ में Allow और Skip।" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="मोबाइल डेटा चरण: Wi-Fi only या Wi-Fi and mobile data, साथ में Continue।" width="540" height="1200" loading="lazy" />
  </figure>
</div>

## अगर आप Not now या Skip पर टैप करें

- नोटिफ़िकेशन: Maglev डाउनलोड प्रगति या पूरा होने की सूचना नहीं दिखा सकता, और Android अपना डाउनलोड सेवा नोटिफ़िकेशन नहीं दिखाता। ऐप खुला रहने तक डाउनलोड चलते रहते हैं, पर बैकग्राउंड में Android उन्हें रोकने की ज़्यादा संभावना रखता है।
- डाउनलोड फ़ोल्डर: Maglev स्क्रीन पर पहले से दिख रहा फ़ोल्डर रखता है।
- Keep running: कुछ नहीं बदलता, और फ़ोन के निष्क्रिय रहने पर Android डाउनलोड रोक सकता है।
- **Welcome** पर **Skip setup**: सभी डिफ़ॉल्ट लागू होते हैं, जिसमें मोबाइल डेटा पर डाउनलोड भी शामिल है।

## चुनाव बाद में बदलें

- नोटिफ़िकेशन: Android Settings → Apps → Maglev → Notifications।
- बैटरी: Android Settings → Apps → Maglev → Battery, फिर बैकग्राउंड में बिना रोक के चलने दें। सटीक लेबल आपके Android संस्करण पर निर्भर करता है।
- डाउनलोड फ़ोल्डर: Maglev में Settings → Storage।
- मोबाइल डेटा: Maglev में Settings → Network → Wi-Fi only।
- Android 10 और उससे पुराने पर स्टोरेज एक्सेस: Android Settings → Apps → Maglev → Permissions → Storage।
