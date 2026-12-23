# رسائل أخطاء التخزين

_إصلاح أخطاء التخزين في Maglev المتعلقة بقلة المساحة الفارغة وحدود 4 GB في بطاقات SD بصيغة FAT32 والمجلدات المفقودة والمسارات للقراءة فقط وأذونات Android._

رسائل عن حفظ الملفات أو المساحة الفارغة أو بطاقات SD أو أذونات المجلدات.

ذات صلة: [أين تُحفظ الملفات](/maglev/docs/guides/storage-and-folders)

## الرسائل

### Storage full

لم يتبقَّ على هاتفك مساحة فارغة كافية لهذا التنزيل.

**ما يجب فعله:** وفّر مساحة من إشعار التخزين، أو احذف ملفات قديمة، ثم استأنف.

ذات صلة: [أين تُحفظ الملفات](/maglev/docs/guides/storage-and-folders)

الرمز: DISK_FULL

### Can't save to this folder

أزال Android وصول Maglev إلى مجلد التنزيل المحدد.

**ما يجب فعله:** اضغط على **Pick folder again** واختر مجلدك.

ذات صلة: [أين تُحفظ الملفات](/maglev/docs/guides/storage-and-folders)

الرمز: PERMISSION

### Storage isn't available

المجلد أو بطاقة SD المحددة غير مثبّتة أو منفصلة.

**ما يجب فعله:** أعد إدخال بطاقة SD أو اضغط على **Pick folder again** للعودة إلى `Download/Maglev`.

ذات صلة: [أين تُحفظ الملفات](/maglev/docs/guides/storage-and-folders)

الرمز: STORAGE_UNAVAILABLE

### File is too large for this storage

لا تستطيع بطاقات SD الأقدم بصيغة FAT32 تخزين ملف واحد أكبر من 4 GB.

**ما يجب فعله:** احفظ التنزيل في التخزين الداخلي (`Download/Maglev`) بدلًا من ذلك.

ذات صلة: [أين تُحفظ الملفات](/maglev/docs/guides/storage-and-folders)

الرمز: FILE_TOO_LARGE

### Couldn't copy file to your folder

أنهى Maglev التنزيل لكنه لم يتمكن من نقله إلى مجلدك المختار.

**ما يجب فعله:** تحقق من المساحة الفارغة وأذونات المجلد، ثم اضغط على **Retry**.

الرمز: COPY_FAILED
