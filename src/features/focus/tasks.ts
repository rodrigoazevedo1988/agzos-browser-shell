// 5.3 Foco: lista de tarefas simples (regras puras). Cada tarefa pode guardar a página da
// guia em que foi criada (só http(s), nunca de guia anônima).

export type FocusTask = {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
  /** Página ligada à tarefa (abre numa guia ao clicar). */
  url?: string | undefined;
  urlTitle?: string | undefined;
};

export const TASKS_LIMIT = 200;
export const TASK_TEXT_LIMIT = 200;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isLinkableUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 2048) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const cleanText = (text: unknown) =>
  typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, TASK_TEXT_LIMIT) : "";

export function parseTasks(value: unknown): FocusTask[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tasks: FocusTask[] = [];
  for (const item of value) {
    if (!isObject(item) || typeof item["id"] !== "string" || !item["id"]) continue;
    const text = cleanText(item["text"]);
    if (!text || seen.has(item["id"])) continue;
    seen.add(item["id"]);
    const task: FocusTask = {
      id: item["id"].slice(0, 64),
      text,
      done: item["done"] === true,
      createdAt: Number.isFinite(item["createdAt"]) ? (item["createdAt"] as number) : 0,
    };
    if (isLinkableUrl(item["url"])) {
      task.url = item["url"];
      const title = cleanText(item["urlTitle"]);
      if (title) task.urlTitle = title;
    }
    tasks.push(task);
    if (tasks.length >= TASKS_LIMIT) break;
  }
  return tasks;
}

export function addTask(
  tasks: FocusTask[],
  input: { id: string; text: string; now: number; link?: { url: string; title: string } | null },
): FocusTask[] {
  const text = cleanText(input.text);
  if (!text || tasks.length >= TASKS_LIMIT) return tasks;
  const task: FocusTask = { id: input.id, text, done: false, createdAt: input.now };
  if (input.link && isLinkableUrl(input.link.url)) {
    task.url = input.link.url;
    const title = cleanText(input.link.title);
    if (title) task.urlTitle = title;
  }
  return [...tasks, task];
}

export function toggleTask(tasks: FocusTask[], id: string): FocusTask[] {
  return tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task));
}

export function removeTask(tasks: FocusTask[], id: string): FocusTask[] {
  return tasks.filter((task) => task.id !== id);
}

/** Uma posição para cima (-1) ou para baixo (1); nas pontas não muda. */
export function moveTask(tasks: FocusTask[], id: string, delta: -1 | 1): FocusTask[] {
  const from = tasks.findIndex((task) => task.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= tasks.length) return tasks;
  const next = [...tasks];
  const [task] = next.splice(from, 1);
  next.splice(to, 0, task!);
  return next;
}

export function clearDone(tasks: FocusTask[]): FocusTask[] {
  return tasks.some((task) => task.done) ? tasks.filter((task) => !task.done) : tasks;
}
