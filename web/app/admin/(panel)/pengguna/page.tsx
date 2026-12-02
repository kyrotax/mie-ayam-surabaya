"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, ShieldCheck, UserCheck, UserPlus, UserX, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { SettingsBackLink } from "@/components/admin/ui/SettingsBackLink";
import { Modal } from "@/components/admin/ui/Modal";
import { InputField } from "@/components/admin/ui/Field";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { useToast } from "@/components/admin/ui/Toast";
import { usePanelUser } from "@/components/admin/shell/PanelShell";

type StaffUser = {
  id: string;
  email: string;
  fullName: string;
  role: "owner" | "admin";
  isActive: boolean;
  avatarUrl?: string;
  createdAt: string;
};

export default function AdminPenggunaPage() {
  const currentUser = usePanelUser();
  const { sukses, bahaya } = useToast();

  const [isLoading, setIsLoading] = useState(true);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serviceRoleConfigured, setServiceRoleConfigured] = useState(true);

  // Modal tambah admin
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Modal reset kata sandi
  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const payload = await res.json().catch(() => null);
      setServiceRoleConfigured(Boolean(payload?.serviceRoleConfigured));
      if (!res.ok) {
        throw new Error(payload?.error || "Gagal memuat daftar akun staf.");
      }
      setUsers(Array.isArray(payload?.users) ? payload.users : []);
    } catch (err: any) {
      setLoadError(err?.message || "Gagal memuat daftar akun staf.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!fullName.trim()) {
      setCreateError("Nama lengkap wajib diisi.");
      return;
    }
    if (!email.trim()) {
      setCreateError("Email wajib diisi.");
      return;
    }
    if (password.length < 8) {
      setCreateError("Kata sandi minimal 8 karakter.");
      return;
    }

    setIsCreating(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, password }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.user) {
        throw new Error(payload?.error || "Gagal membuat akun Admin.");
      }
      setUsers((prev) => [...prev, payload.user]);
      setIsCreateOpen(false);
      setFullName("");
      setEmail("");
      setPassword("");
      sukses(`Akun Admin "${payload.user.fullName}" berhasil dibuat.`);
    } catch (err: any) {
      setCreateError(err?.message || "Gagal membuat akun Admin.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggleActive = async (target: StaffUser) => {
    const nextActive = !target.isActive;
    try {
      const res = await fetch(`/api/admin/users/${target.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.user) {
        throw new Error(payload?.error || "Gagal mengubah status akun.");
      }
      setUsers((prev) =>
        prev.map((u) => (u.id === target.id ? { ...u, isActive: payload.user.isActive } : u))
      );
      sukses(
        nextActive
          ? `Akun "${target.fullName}" diaktifkan kembali.`
          : `Akun "${target.fullName}" dinonaktifkan.`
      );
    } catch (err: any) {
      bahaya(err?.message || "Gagal memperbarui status akun.");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (newPassword.length < 8) {
      setResetError("Kata sandi baru minimal 8 karakter.");
      return;
    }

    setIsResetting(true);
    try {
      const res = await fetch(`/api/admin/users/${resetTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error || "Gagal mengatur ulang kata sandi.");
      }
      sukses(`Kata sandi "${resetTarget.fullName}" berhasil diperbarui.`);
      setResetTarget(null);
      setNewPassword("");
    } catch (err: any) {
      setResetError(err?.message || "Gagal mengatur ulang kata sandi.");
    } finally {
      setIsResetting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-5xl space-y-4">
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-6 pb-8">
      <SettingsBackLink />

      <PageHeader
        title="Manajemen akun staf"
        description="Tambah akun kasir/admin baru, pantau profil staf aktif, dan nonaktifkan akses bila diperlukan."
        action={
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setIsCreateOpen(true);
            }}
            className="admin-pill-gradient inline-flex min-h-11 items-center gap-2 rounded-[11px] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_-6px_rgba(200,16,26,0.45)] transition-opacity hover:opacity-95"
          >
            <UserPlus className="w-4 h-4" />
            <span>Tambah akun Admin</span>
          </button>
        }
      />

      {!serviceRoleConfigured && (
        <div className="flex items-start gap-3 rounded-[14px] border border-[#F5B53C]/50 bg-[#FFF8EB] p-4 text-xs text-[#6B4B12]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B7791F]" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">Mode daftar staf saja (`SUPABASE_SERVICE_ROLE_KEY` belum diatur)</p>
            <p className="leading-5">
              Tambahkan variabel <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono">SUPABASE_SERVICE_ROLE_KEY</code> di file <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono">web/.env</code> agar Owner bisa langsung membuat akun Admin baru dan reset kata sandi dari halaman ini.
            </p>
          </div>
        </div>
      )}

      {loadError && (
        <div className="rounded-[14px] border border-[#F4BEB7] bg-[#FBE4E1] p-4 text-xs font-semibold text-[#B42318]">
          {loadError}
        </div>
      )}

      <div className="overflow-hidden rounded-[18px] border border-[#DED8D1] bg-white shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
        {users.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#635552]">
            Belum ada data akun staf di tabel <code className="font-mono">user_profiles</code>.
          </div>
        ) : (
          <div className="divide-y divide-[#ECE7E1]">
            {users.map((staff) => {
              const isSelf = currentUser?.uid === staff.id;
              return (
                <div
                  key={staff.id}
                  className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="admin-pill-gradient flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white">
                      {staff.avatarUrl ? (
                        <img
                          src={staff.avatarUrl}
                          alt={staff.fullName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        staff.fullName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-[#1F1514]">
                          {staff.fullName}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            staff.role === "owner"
                              ? "bg-[#FFF3D6] text-[#8C5B00]"
                              : "bg-[#F3EFE9] text-[#51463E]"
                          }`}
                        >
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          {staff.role === "owner" ? "Owner" : "Admin"}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            staff.isActive
                              ? "bg-[#E4F2E5] text-[#276B2B]"
                              : "bg-[#FDECEB] text-[#A30D15]"
                          }`}
                        >
                          {staff.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#635552]">{staff.email}</p>
                    </div>
                  </div>

                  {staff.role !== "owner" && !isSelf && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(staff);
                          setNewPassword("");
                          setResetError(null);
                        }}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#D4CBC2] bg-white px-3 text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
                      >
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reset sandi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(staff)}
                        className={`inline-flex min-h-10 items-center gap-1.5 rounded-[10px] px-3.5 text-xs font-semibold transition-colors ${
                          staff.isActive
                            ? "bg-[#FDECEB] text-[#A30D15] hover:bg-[#F9D8D6]"
                            : "bg-[#E4F2E5] text-[#276B2B] hover:bg-[#D5EBD7]"
                        }`}
                      >
                        {staff.isActive ? (
                          <>
                            <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Nonaktifkan</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Aktifkan</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Tambah Akun Admin */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Tambah Akun Admin Baru"
      >
        <form onSubmit={handleCreateAdmin} className="space-y-4">
          {createError && (
            <div className="rounded-xl border border-[#F4BEB7] bg-[#FBE4E1] p-3 text-xs font-semibold text-[#B42318]">
              {createError}
            </div>
          )}

          <InputField
            label="Nama Lengkap"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="mis. Budi (Kasir Shift Siang)"
          />

          <InputField
            label="Email Login"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="kasir@mieayamsurabaya.id"
          />

          <InputField
            label="Kata Sandi Awal (min. 8 karakter)"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimal 8 karakter"
            helperText="Admin dapat mengganti kata sandi ini sendiri melalui menu Akun saya."
          />

          <div className="flex justify-end gap-3 border-t border-[#ECE6DF] pt-4">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="min-h-11 rounded-[11px] border border-[#D4CBC2] px-4 text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isCreating}
              className="admin-pill-gradient inline-flex min-h-11 items-center gap-1.5 rounded-[11px] px-5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{isCreating ? "Membuat..." : "Buat Akun Admin"}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Reset Kata Sandi */}
      <Modal
        isOpen={!!resetTarget}
        onClose={() => setResetTarget(null)}
        title={`Reset Kata Sandi: ${resetTarget?.fullName || ""}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          {resetError && (
            <div className="rounded-xl border border-[#F4BEB7] bg-[#FBE4E1] p-3 text-xs font-semibold text-[#B42318]">
              {resetError}
            </div>
          )}

          <InputField
            label="Kata Sandi Baru (min. 8 karakter)"
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Masukkan kata sandi baru"
          />

          <div className="flex justify-end gap-3 border-t border-[#ECE6DF] pt-4">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="min-h-11 rounded-[11px] border border-[#D4CBC2] px-4 text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isResetting}
              className="admin-pill-gradient min-h-11 rounded-[11px] px-5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
            >
              {isResetting ? "Menyimpan..." : "Simpan Kata Sandi"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
