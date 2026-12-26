# الأذونات والتشغيل الأول

_تعرّف على ما تطلبه شاشات الإذن عند تشغيل Maglev لأول مرة على Android، وما يحدث إذا سمحت بكل إذن أو تخطيته، وأين تغيّرها لاحقًا._

عند فتح Maglev لأول مرة، تُهيّئ بضع شاشات قصيرة الإشعارات ومجلد التنزيل والتشغيل في الخلفية وبيانات الجوال. يمكنك قبول كل إعداد أو المتابعة بدونه، ويمكن تغيير كل اختيار لاحقًا.

## الخطوات بالترتيب

1. **Welcome.** ينقلك **Get started** إلى الخطوة التالية. أما **Skip setup** فينهي الإعداد فورًا ويحتفظ بالإعدادات الافتراضية.

2. **Notifications** (على Android 13 والإصدارات الأحدث فقط). يطلب Maglev الإذن بإشعارك عند اكتمال تنزيل وبعرض تقدمه. يفتح **Allow** نافذة الإشعارات في Android. أما **Not now** فيتابع بدونها. لا تظهر هذه الخطوة على Android 12 والإصدارات الأقدم، لأن هذه الإصدارات لا تملك إذن إشعارات يمكن طلبه.

3. **Download folder.** تعرض الشاشة مكان حفظ الملفات المكتملة، وهو `Download/Maglev` افتراضيًا. يُبقي **Use this folder** هذا المجلد. يفتح ⁦**Choose another…**⁩ منتقي المجلدات في Android. يُبقي **Skip** المجلد الحالي. على Android 10 والإصدارات الأقدم، يطلب **Use this folder** أيضًا إذن الوصول إلى التخزين، لأن الحفظ في مجلد عام يحتاج إليه. إذا رفضت، تعرض الخطوة تحذيرًا وتبقى مفتوحة. وإذا تعذّرت الكتابة المباشرة في المجلد الذي اخترته، ينسخ Maglev كل ملف إليه عند اكتماله، وتوضح الشاشة ذلك.

4. **Keep running.** قد يوقف Android التنزيلات لتوفير البطارية. يفتح **Allow** إعدادات البطارية في Android مع طلب استثناء Maglev، حتى تستمر التنزيلات في الخلفية. يُبقي **Skip** الإعداد كما هو.

5. **Mobile data.** اختر **Wi-Fi only** أو **Wi-Fi and mobile data**، ثم اضغط على **Continue**. يكون **Wi-Fi and mobile data** محددًا في البداية. يجعل **Wi-Fi only** التنزيلات تنتظر حتى تتصل بشبكة Wi-Fi. يحفظ **Continue** الاختيار وينهي الإعداد.

## شكل الشاشات

    ![التشغيل الأول: شاشة Download almost any link مع Get started وSkip setup.](/maglev/docs/screens/permissions-01-welcome.webp)

    ![خطوة الإشعارات: Know when it is done، مع Allow وNot now.](/maglev/docs/screens/permissions-02-notifications.webp)

    ![خطوة مجلد التنزيل: Download/Maglev، مع Use this folder وChoose another… وSkip.](/maglev/docs/screens/permissions-03-folder.webp)

    ![خطوة استمرار التشغيل: Keep running، مع Allow وSkip.](/maglev/docs/screens/permissions-04-background.webp)

    ![خطوة بيانات الجوال: Wi-Fi only أو Wi-Fi and mobile data، مع Continue.](/maglev/docs/screens/permissions-05-mobile-data.webp)

## إذا ضغطت على Not now أو Skip

- الإشعارات: لا يستطيع Maglev عرض تقدم التنزيل أو إشعارات الاكتمال، ولا يعرض Android إشعار خدمة التنزيل. تستمر التنزيلات ما دام التطبيق مفتوحًا، لكن من المرجح أن يوقفها Android في الخلفية.
- مجلد التنزيل: يحتفظ Maglev بالمجلد المعروض على الشاشة.
- استمرار التشغيل: لا يتغير شيء، وقد يوقف Android التنزيلات أثناء خمول الهاتف.
- **Skip setup** في شاشة Welcome: تُطبَّق جميع الإعدادات الافتراضية، بما فيها التنزيل عبر بيانات الجوال.

## تغيير اختيار لاحقًا

- الإشعارات: إعدادات Android → Apps → Maglev → Notifications.
- البطارية: إعدادات Android → Apps → Maglev → Battery، ثم اسمح بالاستخدام غير المقيّد في الخلفية. يعتمد الاسم الدقيق على إصدار Android لديك.
- مجلد التنزيل: في Maglev، Settings → Storage.
- بيانات الجوال: في Maglev، Settings → Network → Wi-Fi only.
- الوصول إلى التخزين على Android 10 والإصدارات الأقدم: إعدادات Android → Apps → Maglev → Permissions → Storage.
