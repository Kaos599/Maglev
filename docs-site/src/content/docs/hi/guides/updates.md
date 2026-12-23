---
title: "Maglev और वीडियो सपोर्ट अपडेट करना"
description: "Maglev Android ऐप अपडेट करें, yt-dlp वीडियो सपोर्ट और फ़िल्टर या स्रोत सूचियाँ ताज़ा करें, साइन की गई रिलीज़ जाँचें, और अपने आप अपडेट जाँच को नियंत्रित करें।"
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>छोटा जवाब:</strong> <strong>Settings → Updates</strong> में ऐप अपडेट, वीडियो सपोर्ट और सूचियाँ हैं। अभी जाँचें, या Maglev को दिन में एक बार जाँचने दें।
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="Updates सेटिंग्स: ऐप वर्ज़न 1.7, Check for updates (up to date), Download on Wi-Fi चुने हुए तीन अपडेट मोड, और अपने आप जाँचने के स्विच।" width="540" height="1200" loading="lazy" />
</figure>

Maglev तीन अलग तरीकों से अपडेट होता है। हर एक की **Settings → Updates** में अपनी पंक्ति है।

## ऐप

- **App version** दिखाता है कि आप क्या चला रहे हैं।
- **Check for updates** अभी कोई नई रिलीज़ ढूँढता है।
- **When an update is found** तय करता है कि आगे क्या हो: **Tell me**, **Download on Wi-Fi, then ask**, या **Install automatically**।
- **Check automatically** Maglev को बंद रहने पर भी दिन में एक बार जाँचने देता है।
- **Check for updates another way** तब सीधे GitHub इस्तेमाल करता है जब साइन की गई अपडेट जानकारी सत्यापित नहीं हो सकती। Maglev इंस्टॉल से पहले फ़ाइल फिर भी जाँचता है, और इंस्टॉल की पुष्टि आप करते हैं।
- **Show new features after updates** छोटी What's new विंडो चालू या बंद करता है।

अपडेट साइन और सत्यापित होते हैं। अगर Android Maglev से ऐप इंस्टॉल करने की अनुमति माँगे, तो इस स्रोत के लिए अनुमति दें: Maglev सिर्फ़ वही इंस्टॉल करता है जो उसने डाउनलोड और जाँचा है।

Maglev सिर्फ़ [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) या [harshdayal.dev/maglev](https://harshdayal.dev/maglev) से इंस्टॉल करें। किसी और के बनाए कॉपी में अपने आप अपडेट होने की क्षमता नहीं होती, और Updates पेज GitHub के लिंक के साथ यह बता देता है।

## वीडियो सपोर्ट

वीडियो साइटें अपने पेज हर समय बदलती रहती हैं, इसलिए Maglev अपना वीडियो सपोर्ट (yt-dlp) अलग से अपडेट करता है:

1. **Settings → Video sites** खोलें।
2. **Check now** नया वीडियो सपोर्ट ढूँढता है और **Update now** उसे इंस्टॉल करता है।

अपने आप अपडेट सिर्फ़ Wi-Fi इस्तेमाल करते हैं। **Update on mobile data** उन्हें आपका डेटा प्लान भी इस्तेमाल करने देता है, और मैन्युअल Update now मोबाइल डेटा इस्तेमाल कर सकता है क्योंकि आपने खुद कहा।

## सूचियाँ

विज्ञापन ब्लॉक सूचियाँ, सर्च स्रोत और ट्रैकर डाउनलोड होने वाली फ़ाइलें हैं, इसलिए वे ऐप अपडेट के बिना ही अपडेट हो जाते हैं:

- **Update lists automatically** रोज़ की जाँच चालू या बंद करता है।
- **Filter lists** दिखाता है कि वे आखिरी बार कब अपडेट हुईं। **Update now** उन्हें ताज़ा करता है।
- **Search sources and trackers** टोरेंट सर्च के लिए वही करता है।

जो सूची डाउनलोड नहीं हो पाती, उसे बाद में फिर कोशिश की जाती है, और टूटी सूची कभी लागू नहीं होती: Maglev पिछली अच्छी वाली रखता है।
