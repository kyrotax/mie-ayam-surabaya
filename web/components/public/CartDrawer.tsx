"use client";

import React, { useEffect, useRef, useState } from "react";
import { useCart, formatRp } from "@/lib/public/CartContext";
import { useLiveData } from "@/lib/public/LiveDataContext";

export default function CartDrawer() {
  const { siteData } = useLiveData();
  const {
    cart,
    allItems,
    totalQty,
    totalPrice,
    isOpen,
    changeQty,
    clearCart,
    openCart,
    closeCart,
  } = useCart();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [diningMode, setDiningMode] = useState<"Makan di tempat" | "Bungkus">("Makan di tempat");
  const [arrivalTime, setArrivalTime] = useState("");
  const [note, setNote] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Sync native <dialog> modal open/close
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen && !dlg.open) {
      dlg.showModal();
    } else if (!isOpen && dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  const handleDialogClose = () => {
    if (isOpen) closeCart();
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      closeCart();
    }
  };

  const cartLines = allItems.filter((item) => (cart[item.id] || 0) > 0);
  const directWaUrl = `https://wa.me/${siteData.kontak.wa}?text=${encodeURIComponent(
    `Halo ${siteData.brandName}, saya ingin bertanya menu dan memesan.`
  )}`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = customerName.trim();
    if (totalQty === 0) {
      setErrorMsg("Pilih menu dulu sebelum mengirim pesanan.");
      return;
    }
    if (!trimmedName) {
      setErrorMsg("Isi namamu supaya pesanan mudah dikenali.");
      return;
    }
    if (arrivalTime && arrivalTime < "13:00") {
      setErrorMsg("Warung buka mulai 13.00. Pilih jam datang setelah itu.");
      return;
    }

    setErrorMsg("");

    const lines = cartLines.map(
      (item) =>
        `- ${cart[item.id]}x ${item.nama} (${formatRp(cart[item.id] * item.harga)})`
    );
    const trimmedNote = note.trim();
    const message =
      `Halo ${siteData.brandName}, saya mau pesan:\n` +
      lines.join("\n") +
      `\n\nTotal: ${formatRp(totalPrice)}` +
      `\nNama: ${trimmedName}` +
      `\nCara makan: ${diningMode}` +
      (arrivalTime ? `\nJam datang: ${arrivalTime.replace(":", ".")}` : "") +
      (trimmedNote ? `\nCatatan: ${trimmedNote}` : "");

    window.open(
      `https://wa.me/${siteData.kontak.wa}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  return (
    <>
      {totalQty === 0 ? (
        <a
          className="fab"
          href={directWaUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Pesan via WhatsApp (buka di tab baru)"
        >
          Pesan via WhatsApp
        </a>
      ) : (
        <button
          className="cartbar"
          type="button"
          onClick={openCart}
          aria-label={`Lihat pesanan (${totalQty} item, total ${formatRp(totalPrice)})`}
        >
          <span>{totalQty} item</span>
          <b>{formatRp(totalPrice)}</b>
          <span className="cartbar__go">Lihat pesanan</span>
        </button>
      )}

      <dialog
        ref={dialogRef}
        className="sheet"
        aria-labelledby="cart-title"
        onClose={handleDialogClose}
        onClick={handleBackdropClick}
      >
        <div className="sheet__in">
          <header className="sheet__hd">
            <h2 id="cart-title">Pesananmu</h2>
            <button
              className="x"
              type="button"
              onClick={closeCart}
              aria-label="Tutup lembar pesanan"
            >
              ×
            </button>
          </header>

          {cartLines.length === 0 ? (
            <p className="empty">Belum ada menu yang dipilih.</p>
          ) : (
            <ul className="cl">
              {cartLines.map((item) => {
                const q = cart[item.id] || 0;
                return (
                  <li key={item.id}>
                    <div>
                      <b>{item.nama}</b>
                      <small>{formatRp(item.harga)}</small>
                    </div>
                    <div className="step">
                      <button
                        type="button"
                        onClick={() => changeQty(item.id, -1)}
                        aria-label={`Kurangi ${item.nama}`}
                      >
                        −
                      </button>
                      <output aria-live="polite">{q}</output>
                      <button
                        type="button"
                        onClick={() => changeQty(item.id, 1)}
                        aria-label={`Tambah ${item.nama}`}
                      >
                        +
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="tot">
            <span>Total</span>
            <b>{formatRp(totalPrice)}</b>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <label className="fld" htmlFor="f-name">
              Nama
              <input
                id="f-name"
                required
                autoComplete="name"
                placeholder="Nama kamu"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (errorMsg) setErrorMsg("");
                }}
              />
            </label>

            <fieldset className="seg">
              <legend>Cara makan</legend>
              <label>
                <input
                  type="radio"
                  name="mode"
                  value="Makan di tempat"
                  checked={diningMode === "Makan di tempat"}
                  onChange={() => setDiningMode("Makan di tempat")}
                />
                <span>Makan di tempat</span>
              </label>
              <label>
                <input
                  type="radio"
                  name="mode"
                  value="Bungkus"
                  checked={diningMode === "Bungkus"}
                  onChange={() => setDiningMode("Bungkus")}
                />
                <span>Bungkus</span>
              </label>
            </fieldset>

            <label className="fld" htmlFor="f-time">
              Perkiraan jam datang
              <input
                id="f-time"
                type="time"
                value={arrivalTime}
                onChange={(e) => {
                  setArrivalTime(e.target.value);
                  if (errorMsg) setErrorMsg("");
                }}
              />
            </label>

            <label className="fld" htmlFor="f-note">
              Catatan
              <textarea
                id="f-note"
                rows={2}
                placeholder="Contoh: tanpa sawi, sambal dipisah"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>

            {errorMsg && (
              <p className="err" role="alert">
                {errorMsg}
              </p>
            )}

            <button
              className="pill pill--wa pill--lg"
              type="submit"
              disabled={cartLines.length === 0}
            >
              Kirim pesanan via WhatsApp
            </button>

            <button
              className="link"
              type="button"
              onClick={clearCart}
            >
              Kosongkan pesanan
            </button>

            <p className="hint">
              Kamu akan diarahkan ke WhatsApp. Periksa pesannya sebelum dikirim.
            </p>
          </form>
        </div>
      </dialog>
    </>
  );
}

