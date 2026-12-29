import { useApp } from "../store/AppProvider.jsx";
import { useDialogs } from "../components/ui.jsx";

/** Ask, delete, then report. A refusal by the server is shown with its reason. */
export function useDelete(menu, kind, remove, onDone) {
  const { can, notify } = useApp();
  const dialogs = useDialogs();
  return async function confirmDelete(id, name, detail) {
    if (!can(menu, "initiate")) return;
    if (
      !(await dialogs.confirm({
        title: `Hapus ${kind}`,
        message: `Hapus ${kind} “${name}”?`,
        detail,
        danger: true,
        confirmLabel: "Hapus",
      }))
    )
      return;
    try {
      await remove(id);
      notify(`${kind[0].toUpperCase()}${kind.slice(1)} “${name}” dihapus.`);
      onDone();
    } catch (error) {
      notify(error.message, "danger");
    }
  };
}
