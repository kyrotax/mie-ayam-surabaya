"use client";

import React, { useState, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { processPhotoExtractionService } from "@/lib/admin/services/order-service";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import {
  AlertCircle,
  Camera,
  Check,
  FileEdit,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  Upload,
} from "lucide-react";

const NOTATION_SHORTCUTS = [
  { code: "MA", name: "Mie Ayam Original" },
  { code: "MP", name: "Mie Ayam Pangsit" },
  { code: "MB", name: "Mie Ayam Bakso" },
  { code: "MK", name: "Mie Ayam Komplit" },
  { code: "Es Teh", name: "Es Teh Manis" },
  { code: "Teh Hangat", name: "Teh Hangat" },
  { code: "Es Teler", name: "Es Teler" },
  { code: "Air Mineral", name: "Air Mineral" },
];

const REVIEW_PREVIEW_MAX_DATA_URL_LEN = 190_000;
const REVIEW_PREVIEW_MAX_BYTES = 160_000;

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.ceil((base64Len * 3) / 4);
}

/**
 * Mengompresi preview lokal untuk halaman Review agar muat di localStorage (< 190k karakter / < 160 KB)
 * tanpa mengunggah foto nota ke Supabase Storage.
 */
function buildReviewPreviewDataUrl(dataUrl: string, rotationDeg = 0): Promise<string> {
  return new Promise((resolve) => {
    const img = document.createElement("img");
    img.onload = () => {
      const normalizedDeg = ((rotationDeg % 360) + 360) % 360;
      const swap = normalizedDeg === 90 || normalizedDeg === 270;
      const srcWidth = swap ? img.height : img.width;
      const srcHeight = swap ? img.width : img.height;

      const dimensionCandidates = [960, 720, 540];
      const qualityCandidates = [0.78, 0.68, 0.58, 0.48, 0.38];

      let bestCandidate = "";

      for (const maxDim of dimensionCandidates) {
        let targetWidth = srcWidth;
        let targetHeight = srcHeight;
        if (targetWidth > targetHeight && targetWidth > maxDim) {
          targetHeight = Math.max(1, Math.round((targetHeight * maxDim) / targetWidth));
          targetWidth = maxDim;
        } else if (targetHeight > maxDim) {
          targetWidth = Math.max(1, Math.round((targetWidth * maxDim) / targetHeight));
          targetHeight = maxDim;
        }

        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl.length < REVIEW_PREVIEW_MAX_DATA_URL_LEN ? dataUrl : "");
          return;
        }

        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.save();
        ctx.translate(targetWidth / 2, targetHeight / 2);
        ctx.rotate((normalizedDeg * Math.PI) / 180);
        const drawWidth = swap ? targetHeight : targetWidth;
        const drawHeight = swap ? targetWidth : targetHeight;
        ctx.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
        ctx.restore();

        for (const quality of qualityCandidates) {
          const candidate = canvas.toDataURL("image/jpeg", quality);
          bestCandidate = candidate;
          if (
            candidate.length < REVIEW_PREVIEW_MAX_DATA_URL_LEN &&
            estimateDataUrlBytes(candidate) < REVIEW_PREVIEW_MAX_BYTES
          ) {
            resolve(candidate);
            return;
          }
        }
      }

      resolve(bestCandidate.length < 200_000 ? bestCandidate : "");
    };
    img.onerror = () => {
      resolve(dataUrl.length < REVIEW_PREVIEW_MAX_DATA_URL_LEN ? dataUrl : "");
    };
    img.src = dataUrl;
  });
}

export default function AdminPesananBaruPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [rotation, setRotation] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = document.createElement("img");
        img.onload = () => {
          const canvas = document.createElement("canvas");
          let width = img.width;
          let height = img.height;
          const maxDim = 1600;

          if (width > height && width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(e.target?.result as string);

          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.92));
        };
        img.onerror = reject;
        img.src = e.target?.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const buildRotatedBlob = (dataUrl: string, deg: number): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const img = document.createElement("img");
      img.onload = () => {
        const radians = (deg * Math.PI) / 180;
        const swap = deg % 180 !== 0;
        const canvas = document.createElement("canvas");
        canvas.width = swap ? img.height : img.width;
        canvas.height = swap ? img.width : img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas tidak tersedia."));
          return;
        }
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(radians);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("Gagal mengonversi gambar."))),
          "image/jpeg",
          0.92
        );
      };
      img.onerror = () => reject(new Error("Gagal memuat pratinjau gambar."));
      img.src = dataUrl;
    });
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage(null);

    const validTypes = ["image/jpeg", "image/png", "image/webp", "image/heic"];
    if (!validTypes.includes(file.type) && !file.name.match(/\.(jpg|jpeg|png|webp|heic)$/i)) {
      setErrorMessage("Format file tidak didukung. Mohon unggah file JPG, PNG, WebP, atau HEIC.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage("Ukuran file terlalu besar (maksimal 10 MB).");
      return;
    }

    setSelectedFile(file);
    setRotation(0);

    try {
      const compressedDataUrl = await compressImage(file);
      setPhotoPreview(compressedDataUrl);
    } catch {
      if (file.name.match(/\.heic$/i) || file.type === "image/heic") {
        setPhotoPreview("/images/fotomie.png");
      } else {
        setSelectedFile(null);
        setErrorMessage("Gagal memproses gambar. Silakan coba lagi.");
      }
    }
  };

  const handleRotate = (dir: "left" | "right") => {
    setRotation((prev) => (dir === "right" ? (prev + 90) % 360 : (prev - 90 + 360) % 360));
  };

  const handleProcessAI = async () => {
    if (!selectedFile || !photoPreview) return;
    setIsProcessing(true);
    setErrorMessage(null);

    try {
      let uploadBlob: File | Blob = selectedFile;
      if (rotation !== 0 && photoPreview.startsWith("data:")) {
        uploadBlob = await buildRotatedBlob(photoPreview, rotation);
      }

      setProcessingStep("Menyiapkan foto catatan & mengirim ke layanan OCR…");
      const reviewPhotoPreview = photoPreview.startsWith("data:")
        ? await buildReviewPreviewDataUrl(photoPreview, rotation)
        : photoPreview;

      const job = await processPhotoExtractionService({
        file: uploadBlob,
        filename: selectedFile.name,
        photoUrl: reviewPhotoPreview,
        photoDataUrl: reviewPhotoPreview.startsWith("data:") ? reviewPhotoPreview : undefined,
      });

      router.push(`/admin/pesanan/${job.id}/review`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal memproses ekstraksi catatan.";
      setErrorMessage(msg);
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <section className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8101A]">
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Input catatan kasir</span>
          </div>
          <h1 className="text-[30px] font-semibold leading-none tracking-[-0.05em] text-[#1F1514] sm:text-[36px]">
            Catat pesanan
          </h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-[#635552]">
            Unggah atau potret catatan pesanan kasir, periksa hasil pembacaan, lalu simpan ke riwayat.
          </p>
        </div>
        <Link
          href="/admin/pesanan/manual/review"
          className="inline-flex min-h-11 items-center gap-2 self-start rounded-[12px] border border-[#D4CBC2] bg-white px-4 text-xs font-semibold text-[#1F1514] shadow-[0_2px_8px_rgba(31,21,20,0.04)] transition-colors hover:border-[#C8101A] hover:bg-[#FAF7F5] hover:text-[#A30D15] sm:self-auto"
        >
          <FileEdit className="h-4 w-4 text-[#635552]" aria-hidden="true" />
          <span>Input manual tanpa foto</span>
        </Link>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-col justify-between gap-3 rounded-[16px] border border-[#E7B9B2] bg-[#FDECEB] p-4 text-xs font-medium text-[#A30D15] sm:flex-row sm:items-center"
        >
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <Link
            href="/admin/pesanan/manual/review"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#E7B9B2] bg-white px-3.5 text-xs font-semibold text-[#A30D15] hover:bg-[#FAF7F5] shrink-0"
          >
            <FileEdit className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Input Manual</span>
          </Link>
        </div>
      )}

      {isProcessing ? (
        <div
          role="status"
          aria-live="polite"
          className="space-y-4 rounded-[22px] border border-[#DED8D1] bg-white p-10 text-center shadow-[0_10px_28px_rgba(46,31,21,0.04)]"
        >
          <div className="mx-auto flex h-16 w-16 animate-spin items-center justify-center rounded-2xl border border-[#F6CFCD] bg-[#FDECEB] text-[#C8101A]">
            <RefreshCw className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="text-xl font-semibold tracking-[-0.025em] text-[#1F1514]">
            Membaca catatan pesanan
          </h2>
          <p className="text-xs font-medium text-[#635552]">
            {processingStep}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Kolom Kiri: Area Foto / Drag & Drop Lebih Fokus */}
          <div className="lg:col-span-7 space-y-4">
            {!photoPreview ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files?.[0]) handleFileChange(e.dataTransfer.files[0]);
                }}
                className="overflow-hidden rounded-[22px] border border-[#D7CEC4] bg-[#FFF9F0] shadow-[0_14px_40px_rgba(57,38,26,0.07)]"
              >
                <div className="admin-hero-gradient relative overflow-hidden px-6 py-5 text-white sm:px-7">
                  <div className="pointer-events-none absolute -right-10 -top-6 h-32 w-48 rotate-[-12deg] opacity-55" aria-hidden="true">
                    <span className="absolute left-0 top-2 h-14 w-48 rounded-[50%] border-t-2 border-[#F5B53C]" />
                    <span className="absolute left-4 top-8 h-14 w-48 rounded-[50%] border-t-2 border-[#F5B53C]" />
                  </div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#FFF3D6]">
                    Pemindai Nota Otomatis
                  </p>
                  <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em] sm:text-2xl">
                    Unggah foto catatan kasir
                  </h2>
                </div>

                <div className="p-5 sm:p-6">
                  <div
                    className={`flex min-h-[300px] flex-col items-center justify-center rounded-[18px] border-[2.5px] border-dashed p-7 text-center transition-all sm:p-10 ${
                      isDragging
                        ? "border-[#C8101A] bg-[#FDECEB]/60 scale-[0.995]"
                        : "border-[#C8B9AB] bg-white hover:border-[#C8101A]/75 hover:bg-[#FAF7F5]/60"
                    }`}
                  >
                    <div className="admin-hero-gradient mb-5 flex h-20 w-20 items-center justify-center rounded-[22px] text-white shadow-[0_14px_30px_-8px_rgba(200,16,26,0.52)]">
                      <Camera className="h-10 w-10" aria-hidden="true" />
                    </div>
                    <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#1F1514] sm:text-xl">
                      {isDragging ? "Lepaskan foto nota di sini" : "Ambil foto atau tarik file catatan"}
                    </h3>
                    <p className="mt-2 max-w-sm text-xs leading-5 text-[#635552]">
                      Mendukung foto kamera langsung, JPG, PNG, WebP, atau HEIC dengan ukuran maksimal 10 MB.
                    </p>

                    <div className="mt-7 flex w-full max-w-sm flex-col gap-3 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="admin-pill-gradient inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[12px] px-4 text-xs font-semibold text-white shadow-[0_10px_24px_-8px_rgba(200,16,26,0.48)] transition-opacity hover:opacity-95"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        <span>Ambil foto</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[12px] border border-[#CFC7BF] bg-white px-4 text-xs font-semibold text-[#1F1514] transition-colors hover:border-[#C8101A] hover:bg-[#FAF7F5] hover:text-[#A30D15]"
                      >
                        <Upload className="h-4 w-4" aria-hidden="true" />
                        <span>Pilih berkas</span>
                      </button>
                    </div>
                  </div>
                </div>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,.heic"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
              </div>
            ) : (
              <div className="space-y-4 rounded-[22px] border border-[#DED8D1] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.04)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE6DF] pb-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#1F1514]">
                      {selectedFile?.name || "Pratinjau foto nota"}
                    </p>
                    {selectedFile && (
                      <p className="text-[11px] text-[#635552]">
                        {(selectedFile.size / (1024 * 1024) >= 1
                          ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                          : `${Math.round(selectedFile.size / 1024)} KB`)}{" "}
                        · Rotasi {rotation}°
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setPhotoPreview(null);
                      setRotation(0);
                    }}
                    className="min-h-9 rounded-lg px-3 text-xs font-semibold text-[#A30D15] hover:bg-[#FDECEB]"
                  >
                    Ganti foto
                  </button>
                </div>

                <div className="relative flex h-[380px] w-full items-center justify-center overflow-hidden rounded-[14px] bg-[#1F1514]">
                  <div
                    style={{ transform: `rotate(${rotation}deg)` }}
                    className="relative h-full w-full transition-transform duration-200"
                  >
                    <Image
                      src={photoPreview}
                      alt="Pratinjau catatan pesanan"
                      fill
                      className="object-contain"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRotate("left")}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#D4CBC2] bg-white px-3 text-xs font-semibold text-[#1F1514] hover:border-[#C8101A] hover:bg-[#FAF7F5]"
                      title="Putar kiri 90 derajat"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>Putar kiri</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotate("right")}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#D4CBC2] bg-white px-3 text-xs font-semibold text-[#1F1514] hover:border-[#C8101A] hover:bg-[#FAF7F5]"
                      title="Putar kanan 90 derajat"
                    >
                      <RotateCw className="h-4 w-4" aria-hidden="true" />
                      <span>Putar kanan</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleProcessAI}
                    className="admin-pill-gradient inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[12px] px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-8px_rgba(200,16,26,0.48)] transition-opacity hover:opacity-95 sm:flex-initial"
                  >
                    <ScanLine className="h-4 w-4" aria-hidden="true" />
                    <span>Baca catatan</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Kolom Kanan: Panduan Foto & Referensi Singkatan */}
          <aside className="lg:col-span-5 space-y-4">
            <div className="space-y-4 rounded-[22px] border border-[#DED8D1] border-l-4 border-l-[#C8101A] bg-white p-6 shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
              <div className="border-b border-[#ECE6DF] pb-3">
                <h2 className="text-base font-semibold tracking-[-0.02em] text-[#1F1514]">
                  Agar catatan mudah terbaca
                </h2>
                <p className="mt-1 text-xs text-[#635552]">
                  Terapkan tiga hal ini sebelum memotret nota kasir.
                </p>
              </div>
              <ul className="space-y-3 text-xs leading-relaxed text-[#51463E]">
                <li className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#C8101A]" aria-hidden="true" />
                  <span>
                    <strong className="text-[#1F1514]">Posisi tegak lurus:</strong> foto seluruh kertas secara utuh dari jarak sedang agar baris tidak terpotong.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#C8101A]" aria-hidden="true" />
                  <span>
                    <strong className="text-[#1F1514]">Cahaya merata:</strong> hindari bayangan tangan atau ponsel menutupi tulisan tinta pada nota.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#C8101A]" aria-hidden="true" />
                  <span>
                    <strong className="text-[#1F1514]">Tulis kode resmi:</strong> sertakan angka porsi yang jelas di samping singkatan menu.
                  </span>
                </li>
              </ul>

              <div className="border-t border-[#ECE6DF] pt-4">
                <p className="mb-2.5 text-xs font-semibold text-[#1F1514]">Singkatan nota yang dikenali</p>
                <div className="grid grid-cols-2 gap-2">
                  {NOTATION_SHORTCUTS.map((item) => (
                    <div
                      key={item.code}
                      className="flex items-center gap-2 rounded-[10px] border border-[#ECE6DF] bg-[#FAF7F5] px-2.5 py-2 text-[11px]"
                    >
                      <code className="rounded bg-[#FDECEB] px-1.5 py-0.5 font-mono font-bold text-[#A30D15]">
                        {item.code}
                      </code>
                      <span className="truncate text-[#51463E]">{item.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 rounded-[16px] border border-[#DED8D1] bg-[#FAF7F5] p-4 text-xs leading-5 text-[#635552]">
              <p className="font-semibold text-[#A30D15]">Pemrosesan OCR Lokal</p>
              <p>
                Foto diproses ke layanan Custom OCR lokal. Bila ada baris yang meragukan, Anda bisa mengoreksi atau menambah item di halaman review berikutnya.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
