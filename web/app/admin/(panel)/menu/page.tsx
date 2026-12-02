"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { MenuItem, MenuCategoryType } from "@/lib/admin/types";
import { can } from "@/lib/admin/permissions";
import { usePanelUser } from "@/components/admin/shell/PanelShell";
import { deleteFileFromStorage, uploadFileToStorage } from "@/lib/storage";
import {
  getMenuListService,
  createMenuItemService,
  updateMenuItemService,
  deleteMenuItemService,
  toggleMenuAvailabilityService,
  reorderMenuService,
} from "@/lib/admin/services/menu-service";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { Drawer } from "@/components/admin/ui/Drawer";
import { ConfirmDialog } from "@/components/admin/ui/ConfirmDialog";
import { InputField, TextareaField, SelectField, SwitchField, TagInputField } from "@/components/admin/ui/Field";
import { useToast } from "@/components/admin/ui/Toast";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import {
  Plus,
  Search,
  Edit,
  Trash2,
  ArrowUp,
  ArrowDown,
  Lock,
  UtensilsCrossed,
  Tag,
  Upload,
} from "lucide-react";

async function compressMenuImage(file: File): Promise<{ blob: Blob; ext: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = document.createElement("img");
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Berkas gambar tidak dapat dibaca."));
      el.src = objectUrl;
    });

    const maxDim = 800;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.max(1, Math.round((height * maxDim) / width));
        width = maxDim;
      } else {
        width = Math.max(1, Math.round((width * maxDim) / height));
        height = maxDim;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, ext: file.name.split(".").pop()?.toLowerCase() || "jpg" };

    ctx.drawImage(img, 0, 0, width, height);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/webp", 0.82)
    );
    if (webpBlob && webpBlob.type === "image/webp") {
      return { blob: webpBlob, ext: "webp" };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.82)
    );
    if (jpegBlob) {
      return { blob: jpegBlob, ext: "jpg" };
    }

    return { blob: file, ext: file.name.split(".").pop()?.toLowerCase() || "jpg" };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function AdminMenuPage() {
  const panelUser = usePanelUser();
  const canManageMenu = panelUser ? can(panelUser.role, "manage_menu") : false;
  const canDeleteMenu = panelUser ? can(panelUser.role, "delete_menu") : false;
  const { sukses, bahaya } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [menuList, setMenuList] = useState<MenuItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("Semua");

  // Drawer Form State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [formName, setFormName] = useState("");
  const [formCategory, setFormCategory] = useState<MenuCategoryType>("Mie Ayam");
  const [formDescription, setFormDescription] = useState("");
  const [formPrice, setFormPrice] = useState<number>(20000);
  const [formAvailable, setFormAvailable] = useState(true);
  const [formAliases, setFormAliases] = useState<string[]>([]);
  const [formImageUrl, setFormImageUrl] = useState("");
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const imageFileInputRef = useRef<HTMLInputElement>(null);

  const clearPendingImage = () => {
    setPendingImageFile(null);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (imageFileInputRef.current) {
      imageFileInputRef.current.value = "";
    }
  };

  useEffect(() => {
    return () => {
      if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    };
  }, [pendingPreviewUrl]);

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setFormError("Pilih berkas gambar yang valid (JPG, PNG, atau WebP).");
      return;
    }
    setFormError(null);
    setPendingImageFile(file);
    const preview = URL.createObjectURL(file);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return preview;
    });
  };

  // Dialog Hapus
  const [deleteTarget, setDeleteTarget] = useState<MenuItem | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const data = await getMenuListService();
        setMenuList(data);
      } catch (err: any) {
        console.error(err);
        bahaya(err?.message || "Gagal memuat daftar menu dari database.");
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [bahaya]);

  const closeDrawer = () => {
    clearPendingImage();
    setIsDrawerOpen(false);
  };

  const openCreateDrawer = () => {
    clearPendingImage();
    setEditingItem(null);
    setFormName("");
    setFormCategory("Mie Ayam");
    setFormDescription("");
    setFormPrice(20000);
    setFormAvailable(true);
    setFormAliases([]);
    setFormImageUrl("/images/menu/mie-ayam.png");
    setFormError(null);
    setIsDrawerOpen(true);
  };

  const openEditDrawer = (item: MenuItem) => {
    clearPendingImage();
    setEditingItem(item);
    setFormName(item.name);
    setFormCategory(item.category === "Makanan" ? "Mie Ayam" : item.category);
    setFormDescription(item.description || "");
    setFormPrice(item.price);
    setFormAvailable(item.isAvailable);
    setFormAliases(item.aliases || []);
    setFormImageUrl(item.imageUrl || "");
    setFormError(null);
    setIsDrawerOpen(true);
  };

  const handleToggleAvailable = async (item: MenuItem) => {
    try {
      const nextVal = !item.isAvailable;
      await toggleMenuAvailabilityService(item.id, nextVal);
      setMenuList((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, isAvailable: nextVal } : m))
      );
      sukses(`Status menu "${item.name}" diubah: ${nextVal ? "Tersedia" : "Habis"}`);
    } catch {
      bahaya("Gagal mengubah ketersediaan.");
    }
  };

  const handleReorder = async (id: number, direction: "up" | "down") => {
    try {
      const reordered = await reorderMenuService(id, direction);
      setMenuList(reordered);
    } catch {
      bahaya("Gagal mengubah urutan.");
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim()) {
      setFormError("Nama menu wajib diisi.");
      return;
    }
    if (formPrice < 0) {
      setFormError("Harga tidak boleh negatif.");
      return;
    }

    // Validasi alias tidak boleh dobel dengan menu lain
    for (const alias of formAliases) {
      const conflicting = menuList.find(
        (m) =>
          m.id !== editingItem?.id &&
          m.aliases.some((a) => a.toLowerCase() === alias.toLowerCase())
      );
      if (conflicting) {
        setFormError(
          `Alias "${alias}" sudah digunakan oleh menu "${conflicting.name}". Gunakan singkatan lain.`
        );
        return;
      }
    }

    setIsSaving(true);
    let uploadedStoragePath: string | null = null;
    try {
      let resolvedImageUrl = formImageUrl;
      if (pendingImageFile) {
        setIsUploadingImage(true);
        try {
          const { blob, ext } = await compressMenuImage(pendingImageFile);
          const itemId = editingItem ? String(editingItem.id) : `draft_${Date.now()}`;
          const { filePath } = await uploadFileToStorage(blob, {
            featureName: "menu",
            itemId,
            filename: `menu.${ext}`,
          });
          uploadedStoragePath = filePath;
          resolvedImageUrl = filePath;
        } finally {
          setIsUploadingImage(false);
        }
      }

      if (editingItem) {
        const payload: Partial<MenuItem> = {
          name: formName,
          category: formCategory,
          description: formDescription,
          price: formPrice,
          isAvailable: formAvailable,
          aliases: formAliases,
        };
        if (uploadedStoragePath || formImageUrl !== (editingItem.imageUrl || "")) {
          payload.imageUrl = resolvedImageUrl;
        }
        const updated = await updateMenuItemService(editingItem.id, payload);
        setMenuList((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        sukses(`Menu "${updated.name}" berhasil diperbarui.`);
      } else {
        const created = await createMenuItemService({
          name: formName,
          category: formCategory,
          description: formDescription,
          price: formPrice,
          isAvailable: formAvailable,
          aliases: formAliases,
          imageUrl: resolvedImageUrl || "/images/fotomie.png",
        });
        setMenuList((prev) => [...prev, created]);
        sukses(`Menu "${created.name}" berhasil ditambahkan.`);
      }
      clearPendingImage();
      setIsDrawerOpen(false);
    } catch (err: any) {
      if (uploadedStoragePath) {
        await deleteFileFromStorage(uploadedStoragePath).catch(() => {});
      }
      setFormError(err.message || "Gagal menyimpan menu.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMenuItemService(deleteTarget.id);
      setMenuList((prev) => prev.filter((m) => m.id !== deleteTarget.id));
      sukses(`Menu "${deleteTarget.name}" berhasil dihapus.`);
      setDeleteTarget(null);
    } catch (err: any) {
      bahaya(err?.message || "Gagal menghapus menu.");
    }
  };

  const filteredMenu = menuList.filter((item) => {
    const matchesSearch =
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.aliases.some((a) => a.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesCategory =
      selectedCategory === "Semua" ||
      item.category === selectedCategory ||
      (selectedCategory === "Mie Ayam" && item.category === "Makanan");
    return matchesSearch && matchesCategory;
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menu dan harga"
        description={
          canManageMenu
            ? "Kelola sajian, harga, ketersediaan, foto, dan singkatan yang biasa ditulis di catatan pesanan."
            : "Daftar menu, harga, dan alias catatan yang berlaku saat ini (mode lihat saja untuk Admin)."
        }
        action={
          canManageMenu ? (
            <button
              type="button"
              onClick={openCreateDrawer}
              className="admin-pill-gradient inline-flex min-h-11 items-center gap-2 rounded-[11px] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_-6px_rgba(200,16,26,0.45)] transition-opacity hover:opacity-95"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah menu</span>
            </button>
          ) : (
            <span className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#DED8D1] bg-[#FAF7F5] px-3.5 text-xs font-semibold text-[#51463E]">
              <Lock className="w-3.5 h-3.5 text-[#A30D15]" aria-hidden="true" />
              <span>Mode lihat saja (Khusus Owner)</span>
            </span>
          )
        }
      />

      {/* Filter & Pencarian */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-[14px] border border-[#DED8D1] bg-white p-4 sm:flex-row">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#6B5240]/60" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama atau alias (mis. ma)..."
            className="h-11 w-full rounded-[10px] border border-[#CFC7BF] pl-9 pr-3 text-sm text-[#1F1514] placeholder:text-[#93877E] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
          />
        </div>

        <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:items-center">
          {["Semua", "Mie Ayam", "Minuman", "Topping/Tambahan"].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-9 rounded-[8px] px-3 text-xs font-semibold transition-colors ${
                selectedCategory === cat
                  ? "admin-pill-gradient text-white"
                  : "bg-[#F5F2EE] text-[#51463E] hover:bg-[#EAE5DF]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Tabel Menu Desktop & Kartu Mobile */}
      <div className="overflow-hidden rounded-[18px] border border-[#DED8D1] bg-white shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
        {filteredMenu.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[#1F1514]">Tidak ada menu yang cocok</p>
            <p className="text-xs text-[#635552]">Ubah kata kunci pencarian atau pilih kategori lain.</p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[#DED8D1] bg-[#F5F2EE] text-[11px] font-semibold text-[#51463E]">
                    {canManageMenu && (
                      <th className="py-3.5 px-4 w-16 text-center whitespace-nowrap">Urutan</th>
                    )}
                    <th className="py-3.5 px-4 whitespace-nowrap">Menu &amp; Foto</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Kategori</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Harga</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Tersedia</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Alias catatan</th>
                    {canManageMenu && (
                      <th className="py-3.5 px-4 text-right whitespace-nowrap">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7E1]">
                  {filteredMenu.map((item, idx) => (
                    <tr key={item.id} className="transition-colors hover:bg-[#FAF7F5]">
                      {canManageMenu && (
                        <td className="py-3 px-4 text-center">
                          <div className="flex flex-col items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleReorder(item.id, "up")}
                              className="p-1.5 rounded-md hover:bg-[#FDECEB] hover:text-[#A30D15] disabled:opacity-25"
                              aria-label={`Geser ${item.name} ke atas`}
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === filteredMenu.length - 1}
                              onClick={() => handleReorder(item.id, "down")}
                              className="p-1.5 rounded-md hover:bg-[#FDECEB] hover:text-[#A30D15] disabled:opacity-25"
                              aria-label={`Geser ${item.name} ke bawah`}
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-[12px] overflow-hidden bg-[#FAF7F5] relative shrink-0 border border-[#E7E0D8] flex items-center justify-center">
                            {item.imageUrl ? (
                              <Image
                                src={item.imageUrl}
                                alt={item.name}
                                fill
                                className="object-cover"
                              />
                            ) : (
                              <UtensilsCrossed className="w-5 h-5 text-[#635552]/50" aria-hidden="true" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-[#1F1514]">{item.name}</div>
                            {item.description && (
                              <div className="text-[11px] text-[#635552] line-clamp-1 max-w-xs">
                                {item.description}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-[#51463E] whitespace-nowrap">
                        {item.category}
                      </td>
                      <td className="py-3 px-4 text-xs font-bold text-[#A30D15] whitespace-nowrap tabular-nums">
                        Rp {item.price.toLocaleString("id-ID")}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {canManageMenu ? (
                          <button
                            type="button"
                            onClick={() => handleToggleAvailable(item)}
                            className={`min-h-8 rounded-[8px] px-3 text-xs font-semibold transition-colors ${
                              item.isAvailable
                                ? "bg-[#E4F2E5] text-[#276B2B] hover:bg-[#d5ebd7]"
                                : "bg-[#FDECEB] text-[#A30D15] hover:bg-[#f9d8d6]"
                            }`}
                          >
                            {item.isAvailable ? "Tersedia" : "Habis"}
                          </button>
                        ) : (
                          <span
                            className={`inline-flex min-h-8 items-center rounded-[8px] px-3 text-xs font-semibold ${
                              item.isAvailable
                                ? "bg-[#E4F2E5] text-[#276B2B]"
                                : "bg-[#FDECEB] text-[#A30D15]"
                            }`}
                          >
                            {item.isAvailable ? "Tersedia" : "Habis"}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {item.aliases.map((a) => (
                            <span
                              key={a}
                              className="rounded-[6px] border border-[#F2D3D0] bg-[#FDECEB]/65 px-2 py-0.5 text-[10px] font-semibold text-[#A30D15]"
                            >
                              {a}
                            </span>
                          ))}
                        </div>
                      </td>
                      {canManageMenu && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditDrawer(item)}
                              className="flex h-10 w-10 items-center justify-center rounded-[9px] text-[#635552] transition-colors hover:bg-[#FAF7F5] hover:text-[#1F1514]"
                              title="Ubah menu"
                              aria-label={`Ubah ${item.name}`}
                            >
                              <Edit className="w-4 h-4" aria-hidden="true" />
                            </button>
                            {canDeleteMenu && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                className="flex h-10 w-10 items-center justify-center rounded-[9px] text-[#A30D15] transition-colors hover:bg-[#FDECEB]"
                                title="Hapus menu"
                                aria-label={`Hapus ${item.name}`}
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#ECE7E1]">
              {filteredMenu.map((item) => (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-[12px] overflow-hidden bg-[#FAF7F5] relative shrink-0 border border-[#E7E0D8] flex items-center justify-center">
                      {item.imageUrl ? (
                        <Image src={item.imageUrl} alt={item.name} fill className="object-cover" />
                      ) : (
                        <UtensilsCrossed className="w-6 h-6 text-[#635552]/50" aria-hidden="true" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-[#1F1514]">{item.name}</div>
                      <div className="text-xs font-bold text-[#A30D15] tabular-nums">
                        Rp {item.price.toLocaleString("id-ID")}
                      </div>
                      <div className="text-[11px] text-[#635552]">{item.category}</div>
                    </div>
                    {canManageMenu ? (
                      <button
                        type="button"
                        onClick={() => handleToggleAvailable(item)}
                        className={`min-h-9 rounded-[8px] px-3 text-xs font-semibold ${
                          item.isAvailable
                            ? "bg-[#E4F2E5] text-[#276B2B]"
                            : "bg-[#FDECEB] text-[#A30D15]"
                        }`}
                      >
                        {item.isAvailable ? "Tersedia" : "Habis"}
                      </button>
                    ) : (
                      <span
                        className={`inline-flex min-h-9 items-center rounded-[8px] px-3 text-xs font-semibold ${
                          item.isAvailable
                            ? "bg-[#E4F2E5] text-[#276B2B]"
                            : "bg-[#FDECEB] text-[#A30D15]"
                        }`}
                      >
                        {item.isAvailable ? "Tersedia" : "Habis"}
                      </span>
                    )}
                  </div>

                  {item.aliases.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {item.aliases.map((a) => (
                        <span
                          key={a}
                          className="text-[10px] px-2 py-0.5 rounded bg-[#FDECEB]/65 text-[#A30D15] border border-[#F2D3D0] font-semibold"
                        >
                          {a}
                        </span>
                      ))}
                    </div>
                  )}

                  {canManageMenu && (
                    <div className="flex justify-end gap-2 pt-2 border-t border-[#ECE7E1]">
                      <button
                        type="button"
                        onClick={() => openEditDrawer(item)}
                        className="min-h-10 px-3.5 rounded-[10px] border border-[#D4CBC2] text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
                      >
                        Ubah
                      </button>
                      {canDeleteMenu && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="min-h-10 px-3.5 rounded-[10px] bg-[#FDECEB] text-[#A30D15] text-xs font-semibold hover:bg-[#F9D8D6]"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Drawer Tambah / Ubah Menu */}
      <Drawer
        isOpen={isDrawerOpen}
        onClose={closeDrawer}
        title={editingItem ? "Ubah Menu" : "Tambah Menu Baru"}
      >
        <form onSubmit={handleSaveForm} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-[#FBE4E1] border border-[#F4BEB7] text-[#B42318] text-xs font-semibold">
              {formError}
            </div>
          )}

          <InputField
            label="Nama Menu"
            required
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            placeholder="mis. Mie Ayam Original"
          />

          <SelectField
            label="Kategori"
            value={formCategory}
            onChange={(e) => setFormCategory(e.target.value as MenuCategoryType)}
          >
            <option value="Mie Ayam">Mie Ayam</option>
            <option value="Topping/Tambahan">Topping/Tambahan</option>
            <option value="Minuman">Minuman</option>
          </SelectField>

          <InputField
            label="Harga (Rupiah)"
            type="number"
            min={0}
            required
            value={formPrice}
            onChange={(e) => setFormPrice(Number(e.target.value))}
            placeholder="20000"
          />

          <TextareaField
            label="Deskripsi Sajian"
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            placeholder="Deskripsi singkat rasa dan topping..."
          />

          <div className="space-y-2">
            {(pendingPreviewUrl || formImageUrl) && (
              <div className="flex items-center gap-3 rounded-xl border border-[#E7E0D8] bg-[#FAF7F5] p-2.5">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E7E0D8] bg-white">
                  <Image
                    src={pendingPreviewUrl || formImageUrl}
                    alt="Preview foto menu"
                    fill
                    className="object-cover"
                    unoptimized
                  />
                </div>
                <div className="min-w-0 flex-1 text-xs">
                  <p className="truncate font-semibold text-[#1F1514]">
                    {pendingImageFile ? pendingImageFile.name : "Foto saat ini"}
                  </p>
                  <p className="text-[11px] text-[#635552]">
                    {pendingImageFile
                      ? "Akan dikompres & diunggah saat klik Simpan Menu"
                      : "Tersimpan"}
                  </p>
                </div>
                {pendingImageFile && (
                  <button
                    type="button"
                    onClick={clearPendingImage}
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[#A30D15] hover:bg-[#FDECEB]"
                  >
                    Batal pilih
                  </button>
                )}
              </div>
            )}
            <InputField
              label="URL Foto Menu"
              value={formImageUrl}
              onChange={(e) => {
                clearPendingImage();
                setFormImageUrl(e.target.value);
              }}
              placeholder="/images/menu/mie-ayam.png"
              helperText="Gunakan path gambar atau pilih berkas (otomatis dikompres & diunggah saat disimpan)"
            />
            <div className="flex items-center gap-2 pt-1">
              <input
                ref={imageFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleImageFileChange}
              />
              <button
                type="button"
                onClick={() => imageFileInputRef.current?.click()}
                disabled={isSaving || isUploadingImage}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#3B2416]/20 bg-white hover:bg-[#FAF8F5] text-xs font-semibold text-[#3B2416] transition disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isUploadingImage ? "Mengunggah..." : "Pilih Berkas Foto"}</span>
              </button>
            </div>
          </div>

          <SwitchField
            checked={formAvailable}
            onChange={setFormAvailable}
            label="Status Ketersediaan"
            description="Jika dimatikan, menu akan ditandai HABIS"
          />

          <TagInputField
            tags={formAliases}
            onChange={setFormAliases}
            label="Alias atau singkatan catatan"
            helperText="Dipakai untuk mengenali tulisan di catatan, misalnya 'MA' untuk Mie Ayam."
          />

          <div className="pt-4 border-t border-[#ECE6DF] flex justify-end gap-3">
            <button
              type="button"
              onClick={closeDrawer}
              className="min-h-11 px-4 rounded-[11px] border border-[#D4CBC2] text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving || isUploadingImage}
              className="admin-pill-gradient min-h-11 px-5 rounded-[11px] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
            >
              {isSaving ? "Menyimpan..." : "Simpan Menu"}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Dialog Konfirmasi Hapus */}
      <ConfirmDialog
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Hapus Menu?"
        message={`Apakah Anda yakin ingin menghapus menu "${deleteTarget?.name}"? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus Menu"
        isDanger={true}
      />
    </div>
  );
}

