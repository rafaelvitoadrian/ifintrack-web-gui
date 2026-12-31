import React from "react";
import { useApp } from "../store/AppProvider.jsx";
import { fmtMoney } from "../utils/format.js";
import { budgetName, budgetStatus, periods } from "../utils/budget.js";
import { RowLink } from "./ui.jsx";

/** Budgets with what is left; the name opens the spending behind it. */
export function BudgetList({ rows, actions, showPeriod }) {
  const { go } = useApp();
  return (
    <ul className="budget-list">
      {rows.map((row) => {
        const { used, tone, text } = budgetStatus(row);
        return (
          <li key={row.id} className={tone}>
            <div className="budget-head">
              <span>
                <RowLink
                  onClick={() =>
                    go("report", {
                      section: "expense",
                      unit: row.period,
                      ...(row.category_id && {
                        category: {
                          id: row.category_id,
                          name: budgetName(row),
                        },
                      }),
                    })
                  }
                >
                  {budgetName(row)}
                </RowLink>
                {showPeriod && <small> {periods[row.period].now}</small>}
              </span>
              <span className="money">
                <strong>{fmtMoney(row.spent)}</strong> dari{" "}
                {fmtMoney(row.amount)}
              </span>
            </div>
            <span className="bar-track">
              <span style={{ width: `${Math.min(used, 100)}%` }} />
            </span>
            <div className="budget-foot">
              <p>{text}</p>
              {actions?.(row)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
