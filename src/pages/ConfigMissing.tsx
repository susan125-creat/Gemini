import { LogoMark } from '@/components/ui/Logo';

/** Tampil jika variabel lingkungan Supabase belum diatur saat build. */
export function ConfigMissing() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-6 py-12">
      <LogoMark size={36} />
      <h1 className="mt-6 text-[26px] font-extrabold tracking-tight">Database belum terhubung</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
        DUIT KITA butuh project Supabase untuk menyimpan data di cloud. Atur dua variabel lingkungan berikut, lalu build ulang aplikasi:
      </p>
      <pre className="mt-5 overflow-x-auto rounded-2xl bg-surface-3 p-4 text-[13px] leading-relaxed">{`VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon / publishable key>`}</pre>
      <p className="mt-4 text-[14px] text-ink-2">Panduan lengkap ada di README bagian “Deploy ke internet”.</p>
    </div>
  );
}
