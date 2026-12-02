"use client";

import { Suspense, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Mail,
} from "lucide-react";
import { supabase } from "@/src/supabaseClient";
import { resolveAccountRoleFromDb } from "@/lib/admin/auth/supabase-user";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reason = searchParams.get("reason");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  useEffect(() => {
    if (reason === "expired") setErrorMsg("Sesi berakhir. Masuk kembali untuk melanjutkan.");
    if (reason === "owner-only") setErrorMsg("Panel ini hanya dapat dibuka oleh Owner.");
  }, [reason]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setTimeout(
      () => setLockoutSeconds((current) => current - 1),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [lockoutSeconds]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lockoutSeconds > 0 || isLoading) return;

    setErrorMsg(null);
    setIsLoading(true);

    try {
      // 2) For Sign In: Use supabase.auth.signInWithPassword({ email, password })
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        const attempts = failedAttempts + 1;
        setFailedAttempts(attempts);
        if (attempts >= 5) {
          setLockoutSeconds(30);
          setErrorMsg("Terlalu banyak percobaan gagal. Coba lagi dalam 30 detik.");
        } else {
          setErrorMsg(error.message);
        }
        setIsLoading(false);
        return;
      }

      // Only redirect when a real session exists after login
      if (!data?.session) {
        setErrorMsg("Sesi login tidak ditemukan. Silakan periksa akun atau konfirmasi email Anda.");
        setIsLoading(false);
        return;
      }

      // Check role & active status from user_profiles (with fallback before SQL migration)
      const user = data.user;
      const { role, isActive } = await resolveAccountRoleFromDb(supabase, user);

      if (!isActive && role) {
        await supabase.auth.signOut();
        setErrorMsg("Akun Anda sedang dinonaktifkan oleh Owner. Hubungi Owner untuk mengaktifkan kembali.");
        setIsLoading(false);
        return;
      }

      if (!role || !isActive) {
        await supabase.auth.signOut();
        setErrorMsg("Akses ditolak: Login hanya tersedia untuk Owner dan Admin.");
        setIsLoading(false);
        return;
      }

      setFailedAttempts(0);
      const requestedPath = searchParams.get("next");
      const destination =
        requestedPath?.startsWith("/admin") && !requestedPath.startsWith("//")
          ? requestedPath
          : "/admin";
      router.replace(destination);
      router.refresh();
    } catch (err: any) {
      setErrorMsg(err?.message || "Login tidak dapat diproses. Coba lagi.");
      setIsLoading(false);
    }
  };

  const fillOwnerDemo = () => {
    setEmail("mieayamsurabaya.owner@gmail.com");
    setPassword("Owner12345!");
    setErrorMsg(null);
  };

  const showDemo = process.env.NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS !== "false";

  return (
    <div className="w-full max-w-[480px]">
      <div className="mb-9">
        <p className="text-sm font-semibold text-[#C8101A]">Akses Owner & Admin</p>
        <h2 className="mt-3 text-[clamp(2.2rem,5vw,3.6rem)] font-semibold leading-[1.02] tracking-[-0.05em] text-[#1F1514]">
          Masuk ke ruang kerja
        </h2>
        <p className="mt-4 max-w-md text-sm leading-6 text-[#635552]">
          Gunakan akun Owner atau Admin untuk mengelola operasional Mie Ayam Surabaya.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="email" className="mb-2 block text-sm font-semibold text-[#1F1514]">
            Email
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#7B6E64]" strokeWidth={1.7} aria-hidden="true" />
            <input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Email Owner"
              disabled={lockoutSeconds > 0}
              className="h-14 w-full rounded-[14px] border border-[#CFC6BC] bg-white pl-12 pr-4 text-base text-[#1F1514] placeholder:text-[#8A7E75] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/20 disabled:bg-[#EEE9E4]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="password" className="mb-2 block text-sm font-semibold text-[#1F1514]">
            Kata sandi
          </label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#7B6E64]" strokeWidth={1.7} aria-hidden="true" />
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Masukkan kata sandi"
              disabled={lockoutSeconds > 0}
              className="h-14 w-full rounded-[14px] border border-[#CFC6BC] bg-white pl-12 pr-14 text-base text-[#1F1514] placeholder:text-[#8A7E75] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/20 disabled:bg-[#EEE9E4]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((current) => !current)}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-2 my-auto flex h-11 w-11 items-center justify-center rounded-[10px] text-[#635552] transition-colors hover:bg-[#FAF7F5] hover:text-[#1F1514] focus-visible:outline-2 focus-visible:outline-[#C8101A]"
              aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            >
              {showPassword ? (
                <EyeOff className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Eye className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading || lockoutSeconds > 0}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-[#C8101A] to-[#A30D15] px-5 text-sm font-semibold text-white shadow-[0_12px_26px_-10px_rgba(200,16,26,0.55)] transition-all hover:from-[#B50E17] hover:to-[#8A0A11] active:from-[#A30D15] active:to-[#76080D] disabled:bg-none disabled:bg-[#A99E96] disabled:shadow-none"
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Memeriksa akun...
            </>
          ) : lockoutSeconds > 0 ? (
            `Coba lagi dalam ${lockoutSeconds} detik`
          ) : (
            "Masuk sebagai Owner / Admin"
          )}
        </button>
      </form>

      {/* 4) Simple error handling: small error message under the form */}
      {errorMsg && (
        <div
          role="alert"
          aria-live="polite"
          className="mt-4 flex items-start gap-2.5 rounded-[12px] border border-[#E7B9B2] bg-[#FDECEB] p-3 text-sm font-medium leading-5 text-[#A30D15]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <p className="mt-5 text-center text-xs leading-5 text-[#635552]">
        Akses panel diberikan melalui akun Owner atau Admin yang terdaftar.
      </p>

      {showDemo && (
        <div className="mt-8 border-t border-[#DED5CC] pt-6">
          <button
            type="button"
            onClick={fillOwnerDemo}
            className="flex min-h-14 w-full items-center justify-between gap-4 rounded-[14px] border border-[#DFC79A] bg-[#FFF9F0] px-4 text-left transition-colors hover:border-[#C8101A] hover:bg-white"
          >
            <span>
              <span className="block text-xs font-semibold text-[#A30D15]">Isi akun demo Owner</span>
              <span className="mt-1 block text-xs text-[#635552]">mieayamsurabaya.owner@gmail.com</span>
            </span>
            <span className="text-xs font-semibold text-[#1F1514]">Isi otomatis</span>
          </button>
        </div>
      )}
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <main className="admin-hero-gradient min-h-screen lg:grid lg:grid-cols-[minmax(360px,.82fr)_minmax(560px,1.18fr)]">
      <section className="relative flex flex-col justify-between gap-6 overflow-hidden px-6 pb-8 pt-7 text-white sm:px-10 lg:min-h-screen lg:p-12 xl:p-16" aria-labelledby="brand-heading">
        <div className="pointer-events-none absolute -bottom-24 -right-28 h-64 w-[460px] rotate-[-12deg] opacity-40 lg:-bottom-16 lg:-left-24 lg:right-auto lg:h-80 lg:w-[620px] lg:rotate-[-8deg] lg:opacity-65" aria-hidden="true">
          <span className="absolute left-0 top-6 h-28 w-[620px] rounded-[50%] border-t-2 border-[#F5B53C]" />
          <span className="absolute left-8 top-20 h-28 w-[620px] rounded-[50%] border-t-2 border-[#F5B53C]" />
          <span className="absolute left-16 top-[136px] h-28 w-[620px] rounded-[50%] border-t-2 border-[#F5B53C]" />
        </div>

        <div className="relative flex items-center gap-3">
          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-[13px] border border-[#F5B53C] bg-[#5A0A0E] lg:h-12 lg:w-12 lg:rounded-[14px]">
            <Image
              src="/images/logo-umkm.jpg"
              alt="Logo Mie Ayam Surabaya"
              fill
              sizes="48px"
              className="object-cover"
              priority
            />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight text-white">Mie Ayam Surabaya</p>
            <p className="mt-0.5 text-xs font-medium text-[#FFF3D6]">Panel Masuk</p>
          </div>
        </div>

        <div className="relative max-w-md text-left">
          <h1 id="brand-heading" className="font-display text-[2rem] font-semibold uppercase leading-[0.96] tracking-[-0.03em] text-white sm:text-[2.6rem] lg:text-[clamp(3.1rem,5.2vw,5.4rem)] lg:leading-[.9] lg:tracking-[-0.035em]">
            Kendali warung, satu tempat.
          </h1>
          <p className="mt-2.5 max-w-sm text-xs leading-5 text-[#FDECEB] sm:text-sm sm:leading-6 lg:mt-5">
            Kelola status toko, pesanan, menu, dan laporan dari satu panel.
          </p>
        </div>

        <p className="relative hidden text-xs text-[#FDECEB]/90 lg:block">Mie Ayam Surabaya, Sidoarjo</p>
      </section>

      <section className="relative flex min-h-[calc(100vh-215px)] items-start justify-center rounded-t-[28px] bg-[#FAF7F5] px-6 py-9 sm:items-center sm:px-10 sm:py-12 lg:min-h-screen lg:rounded-l-[38px] lg:rounded-tr-none lg:px-14 xl:px-20">
        <Suspense fallback={<p className="text-sm text-[#6E6259]">Memuat halaman login...</p>}>
          <LoginForm />
        </Suspense>
      </section>
    </main>
  );
}
