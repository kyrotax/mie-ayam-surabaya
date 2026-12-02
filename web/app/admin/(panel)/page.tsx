"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  MessageSquareText,
  ReceiptText,
} from "lucide-react";
import type {
  ChatLog,
  ExtractionJob,
  Order,
  StatusLogEntry,
  StoreStatus,
} from "@/lib/admin/types";
import {
  getExtractionJobsService,
  getOrdersService,
} from "@/lib/admin/services/order-service";
import {
  getStatusLogsService,
  getStoreStatusService,
  updateStoreStatusService,
} from "@/lib/admin/services/status-service";
import { getChatLogsService } from "@/lib/admin/services/chatbot-service";
import { can } from "@/lib/admin/permissions";
import { usePanelUser } from "@/components/admin/shell/PanelShell";
import { ConfirmDialog } from "@/components/admin/ui/ConfirmDialog";
import { ErrorState } from "@/components/admin/ui/ErrorState";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { useToast } from "@/components/admin/ui/Toast";

type DashboardData = {
  storeStatus: StoreStatus;
  orders: Order[];
  jobs: ExtractionJob[];
  statusLogs: StatusLogEntry[];
  chats: ChatLog[];
  today: string;
};

const wibDate = (date: Date) =>
  new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);

const shortDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

const longDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const orderTime = (date: string) =>
  new Date(date).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });

const rupiah = (amount: number) => `Rp ${amount.toLocaleString("id-ID")}`;

export default function AdminDashboardPage() {
  const panelUser = usePanelUser();
  const canViewReports = panelUser ? can(panelUser.role, "view_reports") : false;
  const { sukses, bahaya } = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<boolean | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const loadData = async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      const [storeStatus, orders, jobs, statusLogs, chats] = await Promise.all([
        getStoreStatusService(),
        getOrdersService(),
        getExtractionJobsService(),
        getStatusLogsService(),
        getChatLogsService(),
      ]);
      setData({ storeStatus, orders, jobs, statusLogs, chats, today: wibDate(new Date()) });
    } catch {
      setData(null);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const confirmStatusChange = async () => {
    if (pendingStatus === null || !data) return;
    setIsUpdatingStatus(true);
    try {
      const storeStatus = await updateStoreStatusService(
        {
          isOpen: pendingStatus,
          statusNote: pendingStatus
            ? "Warung sedang buka melayani pelanggan."
            : "Warung sedang tutup sementara.",
        },
        "Owner",
        pendingStatus ? "Buka warung" : "Tutup warung"
      );
      const statusLogs = await getStatusLogsService().catch(() => data.statusLogs);
      setData((current) => current && { ...current, storeStatus, statusLogs });
      sukses(pendingStatus ? "Warung sekarang buka." : "Warung sekarang tutup.");
      setPendingStatus(null);
    } catch {
      bahaya("Status toko gagal diubah. Coba lagi.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-label="Memuat ringkasan">
        <Skeleton className="h-20 rounded-[18px]" />
        <Skeleton className="h-[360px] rounded-[22px]" />
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,.65fr)]">
          <Skeleton className="h-[370px] rounded-[24px]" />
          <Skeleton className="h-[370px] rounded-[24px]" />
        </div>
      </div>
    );
  }

  if (hasError || !data) {
    return (
      <ErrorState
        title="Ringkasan belum dapat dimuat"
        message="Data warung dan pesanan gagal diambil. Muat ulang untuk mencoba lagi."
        onRetry={() => void loadData()}
      />
    );
  }

  const { storeStatus, orders, jobs, statusLogs, chats, today } = data;
  const firstDay = addDays(today, -29);
  const chatStart = addDays(today, -6);
  const todayOrders = orders.filter((order) => wibDate(new Date(order.createdAt)) === today);
  const periodOrders = orders.filter((order) => {
    const date = wibDate(new Date(order.createdAt));
    return date >= firstDay && date <= today;
  });
  const todayRevenue = todayOrders.reduce((sum, order) => sum + order.total, 0);
  const todayItems = todayOrders.reduce(
    (sum, order) => sum + order.items.reduce((itemSum, item) => itemSum + item.qty, 0),
    0
  );
  const periodRevenue = periodOrders.reduce((sum, order) => sum + order.total, 0);
  const pendingJobs = jobs.filter((job) => job.status === "perlu_review");
  const closedChats = chats.filter((chat) => {
    const date = wibDate(new Date(chat.timestamp));
    return chat.storeStatusAtTime === "tutup" && date >= chatStart && date <= today;
  });
  const chartData = Array.from({ length: 30 }, (_, index) => {
    const date = addDays(firstDay, index);
    const dayOrders = orders.filter(
      (order) => wibDate(new Date(order.createdAt)) === date
    );
    return {
      date,
      label: shortDate(date),
      orders: dayOrders.length,
      revenue: dayOrders.reduce((sum, order) => sum + order.total, 0),
    };
  });
  const busiestDay = chartData.reduce(
    (highest, day) => (day.orders > highest.orders ? day : highest),
    chartData[0]
  );
  const recentOrders = orders.slice(0, 5);

  return (
    <div className="space-y-6 pb-6">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#6E6259]">{longDate(today)}</p>
          <h1 className="mt-1 text-[clamp(2.15rem,4vw,3.15rem)] font-semibold leading-[1.05] tracking-[-0.045em] text-[#251C17]">
            Operasional hari ini
          </h1>
        </div>
        <Link
          href="/admin/pesanan/baru"
          className="admin-pill-gradient inline-flex min-h-12 items-center justify-center gap-2 self-start rounded-[14px] px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-8px_rgba(200,16,26,0.48)] transition-opacity hover:opacity-95 sm:self-auto"
        >
          <Camera className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
          Catat pesanan
        </Link>
      </header>

      <section
        aria-labelledby="store-status-heading"
        className="grid overflow-hidden rounded-[22px] border border-[#D7CEC4] bg-[#FFF9F0] shadow-[0_14px_40px_rgba(57,38,26,0.07)] md:grid-cols-[minmax(0,1.55fr)_minmax(280px,.72fr)]"
      >
        <div className="admin-hero-gradient relative overflow-hidden p-5 text-white sm:p-7">
          <div className="pointer-events-none absolute hidden sm:block -right-14 top-8 h-56 w-72 rotate-[-12deg] opacity-65" aria-hidden="true">
            <span className="absolute left-0 top-2 h-20 w-72 rounded-[50%] border-t-2 border-[#F5B53C]" />
            <span className="absolute left-5 top-12 h-20 w-72 rounded-[50%] border-t-2 border-[#F5B53C]" />
            <span className="absolute left-10 top-[88px] h-20 w-72 rounded-[50%] border-t-2 border-[#F5B53C]" />
          </div>

          <div className="relative flex h-full max-w-2xl flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-[#FDECEB]">
                <span className={`h-2.5 w-2.5 rounded-full ${storeStatus.isOpen ? "bg-[#4EE38A]" : "bg-[#C9BCBC]"}`} aria-hidden="true" />
                Status warung saat ini
              </div>
              <h2 id="store-status-heading" className="mt-2 text-[clamp(2.5rem,5vw,4.5rem)] font-semibold uppercase leading-[.86] tracking-[-0.06em]">
                {storeStatus.isOpen ? "Buka" : "Tutup"}
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-6 text-[#FDECEB] sm:text-base">
                {storeStatus.statusNote ||
                  (storeStatus.isOpen
                    ? "Warung siap menerima pelanggan dan pesanan baru."
                    : "Warung sedang tidak menerima pesanan baru.")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingStatus(!storeStatus.isOpen)}
              className="mt-4 min-h-11 self-start rounded-[14px] bg-[#FFF9F0] px-5 text-sm font-semibold text-[#A30D15] transition-colors hover:bg-[#FFF0D4]"
            >
              {storeStatus.isOpen ? "Tutup warung sementara" : "Buka warung sekarang"}
            </button>
            <p className="mt-3 text-xs leading-5 text-[#FDECEB]/90">
              {statusLogs[0]
                ? `Status terakhir diubah ${orderTime(statusLogs[0].timestamp)}.`
                : "Belum ada perubahan status yang tercatat."}
            </p>
          </div>
        </div>

        <div className="flex flex-col px-5 py-4 sm:p-6">
          <h2 className="text-xl font-semibold tracking-[-0.025em]">Nota dan pesan</h2>
          <div className="mt-3 flex-1 divide-y divide-[#DED5CB] border-y border-[#DED5CB]">
            <div className="flex min-h-14 items-center gap-3 py-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#FDECEB] text-[#C8101A]">
                <ClipboardCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#1F1514]">
                  {pendingJobs.length ? `${pendingJobs.length} nota perlu diperiksa` : "Semua nota sudah diperiksa"}
                </p>
              </div>
              {pendingJobs.length > 0 ? (
                <Link
                  href={`/admin/pesanan/${pendingJobs[0].id}/review`}
                  className="min-h-11 shrink-0 px-2 py-3 text-xs font-semibold text-[#A30D15] hover:underline"
                >
                  Periksa nota
                </Link>
              ) : (
                <CheckCircle2 className="h-5 w-5 text-[#2E7D32]" strokeWidth={1.8} aria-label="Selesai" />
              )}
            </div>

            <div className="flex min-h-14 items-center gap-3 py-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#FDECEB] text-[#C8101A]">
                <MessageSquareText className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#1F1514]">Pesan saat tutup</p>
                <p className="mt-1 text-xs text-[#635552]">
                  {closedChats.length > 0
                    ? `${closedChats.length} pesan dalam 7 hari terakhir`
                    : "Tidak ada pesan dalam 7 hari terakhir"}
                </p>
              </div>
              <Link
                href="/admin/chatbot"
                className="min-h-11 shrink-0 px-2 py-3 text-xs font-semibold text-[#A30D15] hover:underline"
              >
                Atur balasan
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="grid items-start gap-5 md:grid-cols-[minmax(240px,.65fr)_minmax(0,1.55fr)]">
        <section className="rounded-[22px] border border-[#D7D0C8] bg-white p-5 sm:p-7" aria-labelledby="sales-today-heading">
          <h2 id="sales-today-heading" className="text-lg font-semibold">Penjualan hari ini</h2>
          <p className="mt-2 break-words text-4xl font-semibold tracking-tight tabular-nums">{rupiah(todayRevenue)}</p>
          <p className="mt-2 text-sm text-[#635552]">
            {todayOrders.length ? `${todayOrders.length} pesanan, ${todayItems} item` : "Belum ada pesanan hari ini"}
          </p>
          <div className="mt-5 border-t border-[#E5DFD8] pt-4">
            <h3 className="text-sm font-semibold">30 hari terakhir</h3>
            <p className="mt-1 text-sm text-[#635552]">{periodOrders.length} pesanan, {rupiah(periodRevenue)}</p>
            {canViewReports && (
              <Link href="/admin/laporan" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-[#A30D15] hover:underline">
                Lihat laporan penjualan
              </Link>
            )}
          </div>
        </section>
        <section
          aria-labelledby="order-chart-heading"
          className="min-w-0 rounded-[26px] border border-[#DCD5CD] bg-white p-6 sm:p-8"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 id="order-chart-heading" className="max-w-xl text-xl font-semibold tracking-[-0.025em] text-[#1F1514] sm:text-2xl">
                Kapan pesanan paling ramai?
              </h2>
              <p className="mt-2 text-sm text-[#635552]">
                {shortDate(firstDay)} sampai {shortDate(today)}, berdasarkan pesanan tercatat.
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-[#635552]">Hari terpadat</p>
              <p className="mt-1 text-sm font-semibold text-[#1F1514]">
                {busiestDay.orders > 0
                  ? `${shortDate(busiestDay.date)}, ${busiestDay.orders} pesanan`
                  : "Belum ada data"}
              </p>
            </div>
          </div>

          {chartData.every((day) => day.orders === 0) ? (
            <div className="mt-8 flex h-56 flex-col items-center justify-center border-t border-[#E5DED7] text-center">
              <ReceiptText className="h-7 w-7 text-[#C8101A]" strokeWidth={1.6} aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-[#1F1514]">Belum ada pesanan dalam periode ini</p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-[#635552]">Catat pesanan pertama untuk mulai melihat pola penjualan.</p>
            </div>
          ) : (
            <div className="mt-7 h-64 w-full" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 4, left: -28, bottom: 0 }}>
                  <defs>
                    <linearGradient id="orderFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#C8101A" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#C8101A" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#EEE8E1" />
                  <XAxis
                    dataKey="label"
                    stroke="#796D64"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={36}
                  />
                  <YAxis
                    stroke="#796D64"
                    fontSize={11}
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    formatter={(value) => [value ?? 0, "Pesanan"]}
                    contentStyle={{
                      border: "1px solid #DCD5CD",
                      borderRadius: 12,
                      fontSize: 12,
                      boxShadow: "0 12px 30px rgba(63,36,22,0.08)",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="orders"
                    stroke="#C8101A"
                    strokeWidth={2.5}
                    fill="url(#orderFill)"
                    activeDot={{ r: 5, fill: "#F5B53C", stroke: "#A30D15", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="sr-only">
            <table>
              <caption>Jumlah pesanan per hari selama 30 hari terakhir</caption>
              <thead>
                <tr><th scope="col">Tanggal</th><th scope="col">Pesanan</th></tr>
              </thead>
              <tbody>
                {chartData.map((day) => (
                  <tr key={day.date}><th scope="row">{day.label}</th><td>{day.orders}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="rounded-[26px] border border-[#DCD5CD] bg-white" aria-labelledby="recent-orders-heading">
        <div className="grid xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,.65fr)]">
          <div className="min-w-0 p-6 sm:p-8 xl:border-r xl:border-[#E3DDD6]">
            <div className="flex items-start justify-between gap-5">
              <div>
                <h2 id="recent-orders-heading" className="text-xl font-semibold tracking-[-0.025em] text-[#251C17]">Pesanan terakhir</h2>
                <p className="mt-1 text-sm text-[#6E6259]">Riwayat terbaru dari semua sumber pencatatan.</p>
              </div>
              <Link href="/admin/pesanan" className="min-h-11 shrink-0 px-2 py-3 text-xs font-semibold text-[#A30D15] hover:underline">
                Lihat riwayat
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <div className="mt-6 border-t border-[#E3DDD6] py-10">
                <p className="text-sm font-semibold text-[#251C17]">Belum ada pesanan</p>
                <p className="mt-2 text-xs leading-5 text-[#6E6259]">Gunakan tombol Catat pesanan untuk menambahkan transaksi pertama.</p>
              </div>
            ) : (
              <div className="mt-6 divide-y divide-[#E3DDD6] border-t border-[#E3DDD6]">
                {recentOrders.map((order) => (
                  <Link
                    key={order.id}
                    href={`/admin/pesanan/${order.id}`}
                    className="grid min-h-[78px] grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-4 transition-colors hover:bg-[#FBF8F4] sm:grid-cols-[minmax(140px,.7fr)_minmax(140px,1fr)_auto] sm:px-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#251C17]">{order.orderNumber}</p>
                      <p className="mt-1 text-xs text-[#6E6259]">{orderTime(order.createdAt)}</p>
                    </div>
                    <div className="hidden min-w-0 sm:block">
                      <p className="truncate text-sm text-[#443831]">
                        {order.items.slice(0, 2).map((item) => item.name).join(", ")}
                      </p>
                      <p className="mt-1 text-xs text-[#6E6259]">
                        {order.items.reduce((sum, item) => sum + item.qty, 0)} item, {order.source === "foto" ? "catatan foto" : "input manual"}
                      </p>
                    </div>
                    <p className="text-right text-sm font-semibold text-[#251C17]">{rupiah(order.total)}</p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <aside className="border-t border-[#E3DDD6] bg-[#FBF8F4] p-6 sm:p-8 xl:border-t-0" aria-labelledby="activity-heading">
            <h2 id="activity-heading" className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">Aktivitas warung</h2>
            <p className="mt-1 text-sm text-[#6E6259]">Perubahan status terbaru.</p>
            {statusLogs.length === 0 ? (
              <p className="mt-7 text-sm leading-6 text-[#6E6259]">Belum ada aktivitas yang tercatat.</p>
            ) : (
              <ol className="mt-7 space-y-6">
                {statusLogs.slice(0, 3).map((log, index) => (
                  <li key={log.id} className="relative pl-6">
                    {index < Math.min(statusLogs.length, 3) - 1 && (
                      <span className="absolute left-[5px] top-4 h-[calc(100%+12px)] w-px bg-[#D8CFC6]" aria-hidden="true" />
                    )}
                    <span className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-[#FBF8F4] bg-[#C8101A] ring-1 ring-[#C8101A]" aria-hidden="true" />
                    <p className="text-sm font-semibold text-[#251C17]">{log.action}</p>
                    <p className="mt-1 text-xs leading-5 text-[#6E6259]">{log.actorName}, {orderTime(log.timestamp)}</p>
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>
      </section>

      <ConfirmDialog
        isOpen={pendingStatus !== null}
        onClose={() => setPendingStatus(null)}
        onConfirm={confirmStatusChange}
        isLoading={isUpdatingStatus}
        title={pendingStatus ? "Buka warung sekarang?" : "Tutup warung sementara?"}
        message={pendingStatus
          ? "Status warung akan berubah menjadi buka."
          : "Status warung akan berubah menjadi tutup."}
        confirmText={pendingStatus ? "Buka warung" : "Tutup warung"}
        isDanger={!pendingStatus}
      />
    </div>
  );
}
