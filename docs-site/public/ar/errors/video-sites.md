# رسائل أخطاء مواقع الفيديو

_إصلاح الأخطاء عندما يقرأ Maglev من مواقع الفيديو أو ينزّل منها، بما في ذلك الروابط غير المدعومة ومطالبات تسجيل الدخول وحدود المعدل والفيديوهات المحظورة._

اعثر على الرسالة التي عرضها Maglev أثناء فحص رابط فيديو أو تنزيله.

ذات صلة: [الفيديو والصوت](/maglev/docs/guides/video-and-audio) · [تسجيل الدخول للفيديوهات التي تتطلب حسابًا](/maglev/docs/guides/sign-in)

## الرسائل

### No video Maglev can read here. Open it in Maglev's browser to find the video.

لم يتعرف قارئ الفيديو في Maglev على فيديو مدعوم في هذا الرابط.

**ما يجب فعله:** افتح الرابط في علامة تبويب **Browser** في Maglev، وشغّل الفيديو، وتحقق من **Find videos**.

الرمز: SITE_NOT_SUPPORTED

### This site only shows this video to people who are signed in.

يخفي الموقع هذا الفيديو خلف تحقق من الحساب.

**ما يجب فعله:** سجّل الدخول من **Settings → Video sites → Sites that use your account**، ثم حاول مجددًا. لا ترسل علامات التبويب الخاصة ملفات تعريف ارتباط الحساب.

الرمز: SITE_NEEDS_LOGIN

### Couldn't read this video. Try again.

لم يتمكن Maglev من إنهاء قراءة تفاصيل الفيديو من هذا الموقع.

**ما يجب فعله:** اضغط على **Try again**. إذا استمر الفشل، فشغّل **Settings → Video sites → Update now**.

الرمز: SITE_FAILED

### There's no video in this post. Open it in Maglev's browser to see it.

يشير هذا الرابط إلى منشور بلا فيديو قابل للتنزيل (نصّ أو صور فقط، مثلًا).

**ما يجب فعله:** افتح الصفحة في علامة تبويب **Browser** في Maglev لترى ما فيها.

الرمز: SITE_NO_VIDEO

### The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy.

لم يعرض الموقع إلا صيغ فيديو لا يستطيع Maglev حفظها الآن.

**ما يجب فعله:** حدّث دعم الفيديو من **Settings → Video sites**، أو افتح الصفحة في علامة تبويب **Browser** في Maglev.

الرمز: SITE_NO_FORMAT

### Video sites aren't available in this build.

دعم مواقع الفيديو مفقود أو معطّل في هذه النسخة من Maglev.

**ما يجب فعله:** ثبّت ملف APK رسميًا من [تثبيت Maglev](/maglev/docs/start/install).

الرمز: VIDEO_SITES_UNAVAILABLE

### Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now.

قارئ الفيديو المضمّن أقدم من النسخة التي يحتاجها الموقع حاليًا.

**ما يجب فعله:** اتصل بشبكة Wi-Fi واترك Maglev يحدّث نفسه تلقائيًا، أو اضغط على **Update now** في **Settings → Video sites**.

الرمز: VIDEO_SITES_OUTDATED

### This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Find videos.

يرسل هذا الموقع الفيديو في قطع بث صغيرة بدلًا من ملف مباشر واحد.

**ما يجب فعله:** افتح الصفحة في علامة تبويب **Browser** في Maglev، واضغط على التشغيل، ثم اضغط على الفيديو داخل **Find videos**.

الرمز: SITE_STREAM_ONLY

### The site locks this video, so Maglev can't save it.

يستخدم الفيديو حماية DRM لذا لا يمكن حفظه.

**ما يجب فعله:** لا يتجاوز Maglev حماية DRM.

الرمز: SITE_PROTECTED

### It may be private, removed or blocked where you are.

قد يكون الفيديو خاصًا أو محذوفًا أو محظورًا في منطقتك.

**ما يجب فعله:** افتح الرابط في متصفح للتأكد من أنه لا يزال عامًا ومتاحًا.

الرمز: SITE_UNAVAILABLE

### Try again once it's out.

لم يبدأ هذا الفيديو أو العرض الأول بعد.

**ما يجب فعله:** انتظر حتى يُنشر، ثم حاول مجددًا.

الرمز: SITE_UPCOMING

### Maglev can save it once the stream has ended.

هذا بث مباشر نشط.

**ما يجب فعله:** انتظر حتى ينتهي البث وحاول مجددًا.

الرمز: STREAM_LIVE

### It's empty, or every video in it is private or removed.

لا تحتوي قائمة التشغيل على فيديوهات عامة يستطيع Maglev قراءتها.

**ما يجب فعله:** تحقق في متصفح من أن قائمة التشغيل عامة وتحتوي على فيديوهات.

الرمز: PLAYLIST_EMPTY

### The site didn't answer in time. Try again.

استغرق الموقع وقتًا طويلًا للرد.

**ما يجب فعله:** تحقق من اتصالك بالإنترنت واضغط على **Try again**.

الرمز: READ_TIMEOUT

### Maglev doesn't read video from addresses on your own network.

لا يجلب Maglev صفحات الفيديو من عناوين في شبكتك المنزلية.

**ما يجب فعله:** استخدم رابطًا عامًا على الإنترنت، أو افتح العناوين المحلية مباشرة عند الحاجة.

الرمز: LAN_ADDRESS

### Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later.

غيّرت Snapchat موقعها ولا يستطيع القارئ قراءته الآن.

**ما يجب فعله:** انتظر تحديث دعم الفيديو التلقائي في Maglev، ثم حاول لاحقًا.

الرمز: SITE_SNAPCHAT_DOWN

### Snapchat stories and profiles can't be saved.

قصص Snapchat وملفاتها الشخصية غير مدعومة.

**ما يجب فعله:** جرّب رابط فيديو Spotlight مباشرًا بدلًا من ذلك.

الرمز: SITE_SNAPCHAT_STORY

### Your account can't watch this video. It may be for members only or private.

لا يملك حسابك المسجّل إذن مشاهدة هذا الفيديو.

**ما يجب فعله:** تأكد في متصفح من أن حسابك يستطيع مشاهدته.

الرمز: SITE_SIGN_IN_REFUSED

### YouTube blocked this video even with your account. Signing in again won't help. Try again later.

حجب الموقع الطلب حتى مع تسجيل دخول حسابك.

**ما يجب فعله:** جرّب شبكة أخرى أو أوقف VPN، ثم أعد المحاولة.

الرمز: SITE_BLOCKED_WITH_SIGN_IN

### YouTube is limiting your account or connection for up to an hour. Try again later.

أبطأ الموقع الطلبات من حسابك أو شبكتك مؤقتًا.

**ما يجب فعله:** انتظر قليلًا قبل المحاولة مجددًا، أو أوقف VPN.

الرمز: SITE_RATE_LIMITED

### Turn off private browsing to use your account. On this phone, turning it off also signs you out of every site in Maglev's browser.

لا ترسل علامات التبويب الخاصة ملفات تعريف ارتباط الحساب ولا تحفظها أبدًا.

**ما يجب فعله:** استخدم علامة تبويب عادية أو **Settings → Video sites → Sites that use your account**.

الرمز: SIGN_IN_PRIVATE

### Maglev's browser can't share its sign-in on this phone.

لم يتمكن Maglev من إكمال تسجيل الدخول لهذا الموقع في متصفحه المدمج.

**ما يجب فعله:** استورد ملف ملفات تعريف ارتباط في **Settings → Video sites → Sites that use your account** فقط إذا كنت تثق بالمصدر.

الرمز: SIGN_IN_BROWSER_UNSUPPORTED

### This site only shows this video to people who are signed in.

لم يُعثر على جلسة تسجيل دخول محفوظة لهذا الموقع.

**ما يجب فعله:** سجّل الدخول من **Settings → Video sites → Sites that use your account**.

الرمز: SIGN_IN_MISSING

### Maglev can't open the cookies file you imported any more.

تعذّرت قراءة ملف ملفات تعريف الارتباط المحدد.

**ما يجب فعله:** اختر ملف ⁦`.txt`⁩ صالحًا لملفات تعريف الارتباط وحاول مجددًا.

الرمز: SIGN_IN_FILE_UNREADABLE

### Maglev couldn't use your account just now. Try again.

دعم تسجيل دخول الحساب غير متاح الآن.

**ما يجب فعله:** أعد تشغيل Maglev أو تحقق من وجود تحديث للتطبيق.

الرمز: SIGN_IN_UNAVAILABLE

### Connect to the internet, then try again.

لم يتمكن Maglev من الوصول إلى الموقع عبر اتصالك الحالي.

**ما يجب فعله:** تحقق من Wi-Fi أو بيانات الجوال أو VPN واضغط على **Try again**.

الرمز: NETWORK

### YouTube needs a part of Maglev that doesn't run on this phone. Reinstalling Maglev may fix it.

توقف المساعد اللازم لقراءة صفحة هذا الموقع بشكل غير متوقع.

**ما يجب فعله:** حاول مجددًا، وحدّث دعم الفيديو من **Settings → Video sites**.

الرمز: SITE_JS_ENGINE_FAILED

### This site isn't letting Maglev read this page right now. Open it in Maglev's browser instead.

الرمز: SITE_BLOCKS_READER
