# 🎓 نظام تسجيل المقررات (Online Student Course Registration System)

> **معهد القاهره العالي للهندسة وعلوم الحاسب والإدارة **
> *Cairo Higher Institute for Engineering, Computer Science and Management*

---

## 🌐 رابط المعاينة المباشرة (Live Demo)

يمكنك تجربة النظام مباشرة من خلال الرابط التالي:

🔗 **[اضغط هنا لفتح النظام - Live Demo](https://mohamed-aabdelnabe11.github.io/Final-project_1/)**


---

## 🔑 حسابات التجربة (Demo Accounts)

لتجربة كافة صلاحيات النظام، تم تجهيز الحسابات التالية مسبقاً:

* **كلمة المرور الموحدة لجميع الحسابات:** `12345678`

| الصلاحية (Role) | البريد الإلكتروني (Emails) |
| :--- | :--- |
| **طالب (Student)** | `student1@test.com` • `student2@test.com` • `student3@test.com` • `student4@test.com` |
| **دكتور (Doctor)** | `doctor1@test.com` |
| **مشرف (Admin)** | `admin1@test.com` |

---

## ✨ أبرز المميزات (Key Features)

* **نظام صلاحيات متكامل (RBAC):** واجهات ووظائف مخصصة لكل من الطالب، الدكتور، والمشرف.
* **إدارة المستخدمين من الموقع:** يمكن للمشرف إضافة الحسابات، تعديلها، تعطيلها، حذفها، وتغيير كلمات المرور مباشرة عبر **Supabase Edge Function** (`admin-users`).
* **الصور الشخصية (Avatars):** دعم كامل لرفع وتحديث الصور الشخصية للمستخدمين.
* **واجهة متجاوبة (Responsive):** تصميم يعمل بسلاسة على مختلف المتصفحات والأجهزة.

---

## ⚙️ المميزات التقنية والأمنية (Technical & Security Highlights)

### ⚡ التعامل مع التزامن (Concurrency Handling)
تستخدم عملية تسجيل المقررات دالة PostgreSQL باسم `register_for_course` مع آلية قفل الصفوف **`SELECT ... FOR UPDATE`**. تتم عمليات التحقق من السعة المتاحة والإدخال بالكامل داخل قاعدة البيانات لمنع تجاوز العدد المسموح به للمقرر عند التسجيل المتزامن (Last Seat Concurrency).

### 🔒 الأمان (Security)
* تفعيل سياسات أمان الصفوف (**RLS - Row Level Security**) على جميع الجداول.
* تخزين والتحقق من الصلاحيات (Roles) في جدول `profiles` على مستوى قاعدة البيانات.
* استخدام مفتاح `anon/public` فقط في الواجهة الأمامية، بينما تتم العمليات الحساسة عبر Edge Functions دون كشف `service_role`.
* عدم تخزين كلمات المرور كنص صريح (Plain-text) أبداً.

---

## 🧪 سيناريوهات الاختبار (Testing Scenarios)

يمكن التحقق من كفاءة النظام من خلال السيناريوهات التالية:

- [x] تسجيل الدخول والخروج لكل صلاحية (طالب / دكتور / مشرف)
- [x] التعامل مع بيانات الدخول غير الصحيحة
- [x] تسجيل مقرر، منع التكرار، ورفض التسجيل في المقررات الممتلئة
- [x] حذف (إسقاط) مقرر
- [x] عرض المقررات والطلاب المعيّنين للدكتور
- [x] عمليات المشرف (CRUD) للمقررات والمستخدمين
- [x] التحقق من قيود الصلاحيات (Role-based restrictions)
- [x] اختبار التزامن على المقعد الأخير (Last seat concurrency)
- [x] التوافق مع مختلف المتصفحات والأجهزة (Cross-browser/device)

---

## 📁 هيكل المشروع (Project Structure)

```text
├── assets/
│   └── logo.png
├── supabase/
│   ├── schema.sql
│   ├── policies.sql
│   ├── functions.sql
│   ├── seed.sql
│   ├── avatars.sql
│   └── edge-functions/
│       └── admin-users/
│           └── index.ts
├── index.html
├── style.css
├── app.js
├── config.js
└── README.md
```

---

<details>
<summary><b>🛠️ خطوات التشغيل المحلي / إعادة الإعداد (للمطورين - اضغط للعرض)</b></summary>

### 1. إعداد قاعدة البيانات (Supabase)
1. أنشئ مشروعاً جديداً على **Supabase**.
2. في **SQL Editor** شغّل الملفات بالترتيب:
   1. `supabase/schema.sql`
   2. `supabase/policies.sql`
   3. `supabase/functions.sql`
   4. `supabase/avatars.sql` *(لتفعيل الصور الشخصية)*
   5. `supabase/seed.sql` *(بعد إنشاء حسابات المستخدمين وربطها بالـ profiles)*
3. فعّل خيار **Email/Password Auth**.

### 2. إعداد الدالة السحابية (Edge Function)
لإدارة المستخدمين من لوحة تحكم المشرف:
* عبر لوحة التحكم: **Edge Functions** ⬅ **Deploy a new function** ⬅ باسم `admin-users` والصق محتوى `supabase/edge-functions/admin-users/index.ts`.
* أو عبر الـ CLI:
  ```bash
  supabase functions deploy admin-users
  ```

### 3. إعداد الواجهة الأمامية (`config.js`)
```js
const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR-ANON-PUBLIC-KEY';
```

### 4. الرفع والتشغيل (Deploy)
ارفع المجلد كموقع ثابت (Static Site) على **Vercel** أو **Netlify** بدون Build Command، واجعل `Publish Directory` هو `.`.

</details>
