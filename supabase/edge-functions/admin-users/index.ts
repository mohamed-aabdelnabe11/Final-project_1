// Edge Function: admin-users
// إنشاء / تعديل / حذف المستخدمين بواسطة المشرف فقط.
// يستخدم مفتاح service_role داخل السيرفر فقط (لا يظهر أبداً في المتصفح).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ROLES = ["student", "doctor", "admin"];
const STATUSES = ["active", "inactive"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // عميل بصلاحيات المستخدم الحالي (عشان RLS والـ trigger يشوفوه أدمن)
    const asCaller = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: userData, error: userErr } = await asCaller.auth.getUser();
    if (userErr || !userData.user) return json({ error: "غير مصرح" }, 401);
    const me = userData.user;

    const { data: myProfile } = await asCaller.from("profiles").select("role,status").eq("id", me.id).single();
    if (!myProfile || myProfile.role !== "admin" || myProfile.status !== "active") {
      return json({ error: "هذه العملية للمشرف فقط" }, 403);
    }

    // عميل بصلاحيات كاملة لإدارة حسابات الدخول (Auth)
    const asService = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });

    const body = await req.json();
    const action = body.action;

    if (action === "create") {
      const full_name = String(body.full_name ?? "").trim();
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      const role = String(body.role ?? "");
      if (!full_name) return json({ error: "الاسم مطلوب" }, 400);
      if (!EMAIL_RE.test(email)) return json({ error: "البريد الإلكتروني غير صالح" }, 400);
      if (password.length < 8) return json({ error: "كلمة المرور 8 أحرف على الأقل" }, 400);
      if (!ROLES.includes(role)) return json({ error: "الدور غير صالح" }, 400);

      const { data: created, error: cErr } = await asService.auth.admin.createUser({
        email, password, email_confirm: true,
      });
      if (cErr) {
        const dup = /already|registered|exists/i.test(cErr.message);
        return json({ error: dup ? "هذا البريد مسجل بالفعل" : cErr.message }, 400);
      }
      const { error: pErr } = await asCaller.from("profiles").insert({
        id: created.user.id, full_name, email, role, status: "active",
      });
      if (pErr) {
        await asService.auth.admin.deleteUser(created.user.id); // تراجع
        return json({ error: pErr.message }, 400);
      }
      return json({ ok: true, id: created.user.id });
    }

    if (action === "update") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "معرّف المستخدم مطلوب" }, 400);

      const patch: Record<string, string> = {};
      if (body.full_name !== undefined) {
        const v = String(body.full_name).trim();
        if (!v) return json({ error: "الاسم مطلوب" }, 400);
        patch.full_name = v;
      }
      if (body.role !== undefined) {
        if (!ROLES.includes(body.role)) return json({ error: "الدور غير صالح" }, 400);
        patch.role = body.role;
      }
      if (body.status !== undefined) {
        if (!STATUSES.includes(body.status)) return json({ error: "الحالة غير صالحة" }, 400);
        patch.status = body.status;
      }
      if (id === me.id && ((patch.role && patch.role !== "admin") || patch.status === "inactive")) {
        return json({ error: "لا يمكنك تغيير دورك أو تعطيل حسابك" }, 400);
      }

      const authAttrs: Record<string, unknown> = {};
      if (body.email !== undefined) {
        const email = String(body.email).trim().toLowerCase();
        if (!EMAIL_RE.test(email)) return json({ error: "البريد الإلكتروني غير صالح" }, 400);
        authAttrs.email = email; authAttrs.email_confirm = true;
        patch.email = email;
      }
      if (body.password) {
        if (String(body.password).length < 8) return json({ error: "كلمة المرور 8 أحرف على الأقل" }, 400);
        authAttrs.password = String(body.password);
      }
      if (Object.keys(authAttrs).length) {
        const { error } = await asService.auth.admin.updateUserById(id, authAttrs);
        if (error) return json({ error: /already|registered|exists/i.test(error.message) ? "هذا البريد مسجل بالفعل" : error.message }, 400);
      }
      if (Object.keys(patch).length) {
        const { error } = await asCaller.from("profiles").update(patch).eq("id", id);
        if (error) return json({ error: error.message }, 400);
      }
      return json({ ok: true });
    }

    if (action === "delete") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "معرّف المستخدم مطلوب" }, 400);
      if (id === me.id) return json({ error: "لا يمكنك حذف حسابك" }, 400);
      const { error } = await asService.auth.admin.deleteUser(id); // يحذف الملف الشخصي والتسجيلات (cascade)
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "عملية غير معروفة" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
