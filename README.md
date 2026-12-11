# فريق علاء — موقع التيم

مقر الفريق: كارت لكل عضو، أدوار (مالك / مدير / عضو)، وتوزيع مهام بحالات (جديد، شغال عليه، مستني، خلص). عربي RTL، بدون build، والبيانات محفوظة في ريبو GitHub منفصل.

## الملفات

- `index.html` + `assets/` — الواجهة. الصفحة مقفولة: مش بتعرض أي بيانات قبل كود الإدارة.
- `api/state.js` — مسار الموقع: `GET` بيرجّع الحالة (محتاج توكن)، و`POST` بينفّذ عملية.
- `api/agent.js` — مسار الوكيل (Instinct): قراءة المهام المسندة ليه وتحديث حالتها بمفتاح خاص.
- `lib/store.js` — القراءة والكتابة على ريبو البيانات + العمليات المشتركة.

## الأمان

- القراءة والكتابة كلها على السيرفر. مفيش أي بيانات في الـ HTML أو الـ JS، ومفيش مفاتيح في الريبو.
- كود الإدارة بيتخزن كـ SHA-256 في ملف الحالة؛ طلبه بيبدّل التوكن (`unlock`)، والتوكن هو اللي بيفتح القراءة والكتابة.
- مسار الوكيل محمي بمفتاح `AGENT_KEY` في هيدر `x-agent-key`.
- محاولات الدخول محدودة (١٢ في الدقيقة لكل IP).

## متغيرات البيئة على Vercel

| المتغير | المعنى |
| --- | --- |
| `GH_TOKEN` | توكن GitHub بصلاحية `repo` (سيرفرلس فقط) |
| `GH_DATA_REPO` | ريبو البيانات، مثال `mralaaali-lang/team-site-data` |
| `GH_DATA_BRANCH` | اختياري، الافتراضي `main` |
| `DATA_TOKEN` | توكن الموقع بعد الدخول بكود الإدارة |
| `AGENT_KEY` | مفتاح مسار الوكيل |

## المسارات

```http
GET  /api/state                 Authorization: Bearer <DATA_TOKEN>
POST /api/state                 {"op":"unlock","payload":{"pin":"......"}}   -> {token, state}
POST /api/state                 {"op":"add-member|update-member|delete-member|set-rank|add-task|update-task|delete-task|set-pin","payload":{...}}
GET  /api/agent?assignee=instinct&status=doing     x-agent-key: <AGENT_KEY>
POST /api/agent                 {"id":"t_xxx","status":"done","note":"..."}
POST /api/agent                 {"title":"...","status":"new","note":"..."}
```

الحالات المسموحة: `new`، `doing`، `waiting`، `done`.

## محليًا

```bash
npm i -g vercel
vercel dev
```

<!-- deploy-check: Vercel Git auto-deploy verification -->
