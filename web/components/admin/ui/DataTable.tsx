"use client";

import React from "react";
import { Skeleton } from "./Skeleton";
import { EmptyState } from "./EmptyState";

export interface Column<T> {
  header: React.ReactNode;
  accessorKey?: keyof T;
  className?: string;
  render?: (row: T, index: number) => React.ReactNode;
}

export function DataTable<T extends { id?: string | number }>({
  data,
  columns,
  isLoading = false,
  emptyMessage = "Belum ada data untuk ditampilkan.",
  emptyAction,
  mobileRender,
  onRowClick,
  minTableWidth,
  alwaysTable = false,
  scrollHint,
  scrollRegion,
}: {
  data: T[];
  columns: Column<T>[];
  isLoading?: boolean;
  emptyMessage?: string;
  emptyAction?: React.ReactNode;
  mobileRender?: (row: T, index: number) => React.ReactNode;
  onRowClick?: (row: T) => void;
  minTableWidth?: string;
  alwaysTable?: boolean;
  scrollHint?: string;
  scrollRegion?: { label: string; className: string };
}) {
  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    );
  }

  if (data.length === 0) {
    return <EmptyState title="Tidak Ada Data" description={emptyMessage} action={emptyAction} />;
  }

  return (
    <div className="w-full">
      {/* Tabel dengan scroll horizontal */}
      <div className={`${alwaysTable ? "block" : "hidden md:block"} overflow-hidden rounded-[16px] border border-[#DED8D1] bg-white shadow-[0_6px_18px_rgba(46,31,21,0.03)]`}>
        {scrollHint && (
          <div className="flex items-center justify-between border-b border-[#ECE7E1] bg-[#FAF7F5] px-4 py-2 text-[11px] font-medium text-[#635552] xl:hidden">
            <span>{scrollHint}</span>
            <span aria-hidden="true" className="font-semibold text-[#A30D15]">← Geser →</span>
          </div>
        )}
        <div
          className={`overflow-x-auto ${scrollRegion?.className ?? ""}`}
          role={scrollRegion ? "region" : undefined}
          aria-label={scrollRegion?.label}
          tabIndex={scrollRegion ? 0 : undefined}
        >
          <table className={`w-full border-collapse text-left text-sm ${minTableWidth || ""}`}>
            <thead>
              <tr className="border-b border-[#DED8D1] bg-[#F5F2EE] text-[11px] font-semibold text-[#51463E]">
                {columns.map((col, idx) => (
                  <th key={idx} className={`px-4 py-3.5 ${col.className || ""}`}>
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE7E1] text-[#1F1514]">
              {data.map((row, rIdx) => (
                <tr
                  key={row.id ?? rIdx}
                  onClick={() => onRowClick?.(row)}
                  onKeyDown={(e) => {
                    if (!onRowClick || e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onRowClick(row);
                    }
                  }}
                  tabIndex={onRowClick ? 0 : undefined}
                  className={`min-h-[54px] transition-colors hover:bg-[#FAF7F5] focus-visible:bg-[#FAF7F5] focus-visible:outline-none ${
                    onRowClick ? "cursor-pointer" : ""
                  }`}
                >
                  {columns.map((col, cIdx) => (
                    <td key={cIdx} className={`px-4 py-3.5 ${col.className || ""}`}>
                      {col.render
                        ? col.render(row, rIdx)
                        : col.accessorKey
                        ? String(row[col.accessorKey] ?? "-")
                        : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile View (Daftar Kartu jika alwaysTable=false) */}
      {!alwaysTable && (
        <div className="space-y-3 md:hidden">
          {data.map((row, idx) => (
            <div
              key={row.id ?? idx}
              onClick={() => onRowClick?.(row)}
              className={`rounded-[14px] border border-[#DED8D1] bg-white p-4 ${
                onRowClick ? "cursor-pointer hover:border-[#C8101A] active:bg-[#FAF8F5]" : ""
              }`}
            >
              {mobileRender ? (
                mobileRender(row, idx)
              ) : (
                <div className="space-y-2">
                  {columns.map((col, cIdx) => (
                    <div key={cIdx} className="flex justify-between items-center text-xs">
                      <span className="font-medium text-[#71645B]">{col.header}</span>
                      <div>
                        {col.render
                          ? col.render(row, idx)
                          : col.accessorKey
                          ? String(row[col.accessorKey] ?? "-")
                          : "-"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

