import React from "react";
import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import { useBudgets } from "../hooks/useAccountData.js";
import { useBudgetEditor } from "../hooks/useBudgetEditor.js";
import { useDelete } from "../hooks/useDelete.js";
import { BudgetList } from "../components/BudgetList.jsx";
import {
  Button,
  Empty,
  PageHeader,
  Panel,
  RefreshButton,
  Resource,
} from "../components/ui.jsx";
import { budgetName, periods } from "../utils/budget.js";
import { rangeText } from "../utils/period.js";

export default function Budgets() {
  const { account } = useApp();
  const resource = useBudgets();
  const { budgets = [], categories = [] } = resource.data || {};
  const edit = useBudgetEditor(categories, resource.reload);
  const remove = useDelete(
    "transaksi",
    "anggaran",
    API.deleteBudget,
    resource.reload,
  );
  return (
    <>
      <PageHeader
        title="Anggaran"
        subtitle={`Batas pengeluaran kantong ${account.name}`}
      >
        <Button
          permission="transaksi"
          access="initiate"
          variant="primary"
          icon="plus"
          disabled={!resource.data}
          onClick={() => edit()}
        >
          Buat anggaran
        </Button>
        <RefreshButton onClick={resource.reload} />
      </PageHeader>
      <Resource resource={resource}>
        {!budgets.length && (
          <Panel title="Belum ada anggaran">
            <Empty>
              Tetapkan batas untuk satu kategori, misalnya Makanan, atau untuk
              semua pengeluaran. Sisa dan perkiraannya dihitung dari transaksi.
            </Empty>
          </Panel>
        )}
        {Object.entries(periods).map(([period, { now }]) => {
          const rows = budgets.filter((row) => row.period === period);
          return (
            rows.length > 0 && (
              <Panel
                key={period}
                title={now}
                actions={
                  <span className="result-count">
                    {rangeText(rows[0].date_from, rows[0].date_to)}
                  </span>
                }
              >
                <BudgetList
                  rows={rows}
                  actions={(row) => (
                    <div className="record-actions">
                      <Button
                        variant="quiet"
                        permission="transaksi"
                        access="initiate"
                        aria-label={`Edit anggaran ${budgetName(row)}`}
                        onClick={() => edit(row)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="quiet danger"
                        permission="transaksi"
                        access="initiate"
                        aria-label={`Hapus anggaran ${budgetName(row)}`}
                        onClick={() =>
                          remove(
                            row.id,
                            budgetName(row),
                            "Transaksinya tidak ikut terhapus.",
                          )
                        }
                      >
                        Hapus
                      </Button>
                    </div>
                  )}
                />
              </Panel>
            )
          );
        })}
      </Resource>
    </>
  );
}
