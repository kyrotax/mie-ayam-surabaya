import { PublicLiveDataProvider } from "@/lib/public/LiveDataContext";
import { CartProvider } from "@/lib/public/CartContext";
import Navbar from "@/components/public/Navbar";
import Footer from "@/components/public/Footer";
import CartDrawer from "@/components/public/CartDrawer";
import "./poster.css";

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PublicLiveDataProvider>
      <CartProvider>
        <div className="pub-shell min-h-screen flex flex-col">
          <Navbar />
          <main id="top" className="flex-grow">
            {children}
          </main>
          <Footer />
          <CartDrawer />
        </div>
      </CartProvider>
    </PublicLiveDataProvider>
  );
}
