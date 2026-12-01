"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import { useLiveData } from "./LiveDataContext";
import type { MenuItem } from "@/types/site";

export type CartMap = Record<string, number>;

interface CartContextType {
  cart: CartMap;
  allItems: MenuItem[];
  totalQty: number;
  totalPrice: number;
  isOpen: boolean;
  addItem: (id: string) => void;
  changeQty: (id: string, delta: number) => void;
  clearCart: () => void;
  openCart: () => void;
  closeCart: () => void;
}

const STORAGE_KEY = "mas-cart";

const CartContext = createContext<CartContextType>({
  cart: {},
  allItems: [],
  totalQty: 0,
  totalPrice: 0,
  isOpen: false,
  addItem: () => {},
  changeQty: () => {},
  clearCart: () => {},
  openCart: () => {},
  closeCart: () => {},
});

export function formatRp(n: number): string {
  return "Rp" + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { siteData } = useLiveData();
  const [cart, setCart] = useState<CartMap>({});
  const [isOpen, setIsOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const allItems = useMemo(
    () => [...siteData.menuMakanan, ...siteData.menuMinuman],
    [siteData.menuMakanan, siteData.menuMinuman]
  );

  const itemMap = useMemo(() => {
    const map: Record<string, MenuItem> = {};
    for (const it of allItems) {
      map[it.id] = it;
    }
    return map;
  }, [allItems]);

  // Hydrate from localStorage once on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const clean: CartMap = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "number" && v > 0) {
            clean[k] = Math.min(Math.floor(v), 99);
          }
        }
        setCart(clean);
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  // Persist to localStorage
  useEffect(() => {
    if (!hydrated) return;
    try {
      if (Object.keys(cart).length === 0) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
      }
    } catch {
      // ignore storage errors
    }
  }, [cart, hydrated]);

  const changeQty = useCallback((id: string, delta: number) => {
    setCart((prev) => {
      const nextQty = (prev[id] || 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: Math.min(nextQty, 99) };
    });
  }, []);

  const addItem = useCallback(
    (id: string) => {
      changeQty(id, 1);
    },
    [changeQty]
  );

  const clearCart = useCallback(() => {
    setCart({});
    setIsOpen(false);
  }, []);

  const openCart = useCallback(() => setIsOpen(true), []);
  const closeCart = useCallback(() => setIsOpen(false), []);

  const { totalQty, totalPrice } = useMemo(() => {
    let qty = 0;
    let price = 0;
    for (const [id, q] of Object.entries(cart)) {
      const item = itemMap[id];
      if (item && q > 0) {
        qty += q;
        price += q * item.harga;
      }
    }
    return { totalQty: qty, totalPrice: price };
  }, [cart, itemMap]);

  // Auto-close sheet if cart becomes empty while open
  useEffect(() => {
    if (isOpen && totalQty === 0) {
      setIsOpen(false);
    }
  }, [isOpen, totalQty]);

  return (
    <CartContext.Provider
      value={{
        cart,
        allItems,
        totalQty,
        totalPrice,
        isOpen,
        addItem,
        changeQty,
        clearCart,
        openCart,
        closeCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}

