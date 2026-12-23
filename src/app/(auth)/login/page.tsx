import { LoginForm } from "@/app/(auth)/login/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

  return (
    <div className="mx-auto flex min-h-[70dvh] w-full max-w-sm flex-col justify-center">
      <p className="num mb-10 text-[28px] tracking-[0.12em] text-text">1826</p>

      {configured ? (
        <LoginForm next={next} />
      ) : (
        <p className="text-sec text-c-warn">
          Supabase is not configured. Copy .env.example to .env.local, fill in the Supabase URL and
          anon key, then restart the dev server.
        </p>
      )}
    </div>
  );
}
