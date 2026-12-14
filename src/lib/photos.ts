import { endpoint, type payloadFor } from "./websiteli";
import type { photos } from "../data/photos";

async function prepare(file: File) {
  if (
    !file.size ||
    file.size > 20000000 ||
    !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)
  )
    throw Error();
  const header = new TextDecoder("latin1").decode(
    await file.slice(0, 32).arrayBuffer(),
  );
  const heic = /^....ftyp(heic|heix|hevc|hevx|mif1|msf1)/s.test(header);
  if (!heic && !/^(ÿØÿ|‰PNG\r\n\x1a\n|RIFF....WEBP)/s.test(header))
    throw Error();
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (error) {
    if (!heic) throw error;
    const { heicTo } = await import("heic-to");
    bitmap = await heicTo({ blob: file, type: "bitmap" });
  }
  const canvas = document.createElement("canvas");
  try {
    for (const edge of [2048, 1600, 1280, 960]) {
      const ratio = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", edge === 2048 ? 0.86 : 0.78);
      if (url.startsWith("data:image/jpeg;base64,") && url.length <= 800000) {
        const thumbnail = document.createElement("canvas");
        const scale = Math.min(1, 240 / Math.max(canvas.width, canvas.height));
        thumbnail.width = Math.max(1, Math.round(canvas.width * scale));
        thumbnail.height = Math.max(1, Math.round(canvas.height * scale));
        thumbnail
          .getContext("2d")!
          .drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
        return {
          data: url.split(",")[1],
          preview: thumbnail.toDataURL("image/jpeg", 0.8),
        };
      }
    }
    throw Error();
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

async function post(data: object) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(90000),
  });
  const result = await response.json();
  if (!response.ok || result?.ok !== true) throw Error();
  return result;
}

export function photoPicker(form: HTMLFormElement) {
  const box = form.querySelector<HTMLFieldSetElement>("#photos")!;
  const p = JSON.parse(box.dataset.labels!) as typeof photos.en;
  const state = box.querySelector<HTMLElement>("#photo-state")!;
  const list = box.querySelector<HTMLElement>("#previews")!;
  const warning = box.querySelector<HTMLElement>("#photo-warning")!;
  const progress = box.querySelector("progress")!;
  const items = new Map<HTMLElement, string>();
  let preparing = false;
  function render() {
    state.textContent = items.size ? items.size + " / 20" : "";
    progress.hidden = true;
  }
  warning.querySelector("button")!.onclick = () => {
    warning.hidden = true;
  };
  async function add(files: File[]) {
    if (box.disabled || !files.length) return;
    if (files.length + items.size > 20) {
      warning.hidden = false;
      return;
    }
    preparing = box.disabled = true;
    for (const file of files) {
      state.textContent = p.processing + " " + (items.size + 1);
      const card = document.createElement("div");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = p.remove;
      remove.setAttribute("aria-label", p.remove + " " + file.name);
      remove.onclick = () => {
        items.delete(card);
        card.remove();
        render();
      };
      try {
        const { data, preview } = await prepare(file);
        const img = new Image();
        img.alt = file.name;
        img.src = preview;
        card.append(img);
        items.set(card, data);
      } catch {
        card.setAttribute("role", "alert");
        card.textContent = file.name + " — " + p.invalid;
        items.set(card, "");
      }
      card.append(remove);
      list.append(card);
    }
    preparing = box.disabled = false;
    render();
  }
  for (const button of box.querySelectorAll<HTMLButtonElement>(
    "[data-picker]",
  )) {
    const input = box.querySelector<HTMLInputElement>(
      "#" + button.dataset.picker,
    )!;
    button.onclick = () => input.click();
    input.onchange = () => {
      void add(Array.from(input.files || []));
      input.value = "";
    };
  }
  box.ondragover = (e) => e.preventDefault();
  box.ondrop = (e) => {
    e.preventDefault();
    void add(Array.from(e.dataTransfer?.files || []));
  };
  return {
    get ready() {
      return (
        !preparing && warning.hidden && !Array.from(items.values()).includes("")
      );
    },
    get error() {
      return preparing ? p.processing : !warning.hidden ? p.limit : p.invalid;
    },
    failed: p.failed,
    get data() {
      return Array.from(items.values());
    },
    lock(value: boolean) {
      box.disabled = value;
    },
    clear() {
      items.clear();
      list.replaceChildren();
      render();
    },
    async send(payload: ReturnType<typeof payloadFor>, requestId: string) {
      const total = items.size;
      progress.max = total;
      progress.hidden = false;
      let index = 0;
      function update() {
        progress.value = index;
        state.textContent = p.sending + " " + index + " / " + total;
      }
      update();
      for (const data of items.values()) {
        const result = await post({
          type: "photo",
          requestId,
          total,
          index,
          data,
        });
        if (result.index !== index || result.reference !== "RH-" + requestId)
          throw Error();
        index++;
        update();
      }
      const ack = await post({
        ...payload,
        type: "photo-quote",
        requestId,
        total,
      });
      if (ack.reference !== "RH-" + requestId || ack.photoCount !== total)
        throw Error();
    },
  };
}
