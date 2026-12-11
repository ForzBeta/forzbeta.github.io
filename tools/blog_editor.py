"""Blog editor for techmiguel.github.io: write, save and publish Jekyll posts."""
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import tkinter as tk
import unicodedata
import webbrowser
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

CONFIG = Path(os.environ.get("APPDATA", Path.home())) / "techmiguel-blog-editor.json"
SITE = "https://techmiguel.github.io"

BG, SURFACE, LINE, TEXT, MUTED, ACCENT = "#0a0b0e", "#111318", "#1f232b", "#d4d7dd", "#7a808c", "#00e5ff"
MONO = ("Cascadia Code", 11)


def slugify(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "post"


def serialize(meta, body):
    lines = ["---", f"title: {json.dumps(meta['title'], ensure_ascii=False)}",
             f"tags: {json.dumps(meta['tags'], ensure_ascii=False)}"]
    if meta.get("draft"):
        lines.append("published: false")
    return "\n".join(lines) + "\n---\n\n" + body.strip() + "\n"


def parse(text):
    meta = {"title": "", "tags": [], "draft": False}
    m = re.match(r"---\r?\n(.*?)\r?\n---\r?\n?(.*)", text, re.S)
    if not m:
        return meta, text
    for line in m.group(1).splitlines():
        key, _, val = line.partition(":")
        key, val = key.strip(), val.strip()
        if key == "title":
            meta["title"] = json.loads(val) if val.startswith('"') else val
        elif key == "tags":
            try:
                meta["tags"] = json.loads(val)
            except ValueError:
                meta["tags"] = [t.strip() for t in val.strip("[]").split(",") if t.strip()]
        elif key == "published":
            meta["draft"] = val == "false"
    return meta, m.group(2).lstrip("\n")


def git(repo, *args):
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, creationflags=flags)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip())
    return r.stdout


class Editor(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("blog editor // techmiguel")
        self.geometry("1100x720")
        self.configure(bg=BG)
        self.repo = self.load_repo()
        self.path = None
        self.style()
        self.build()
        self.refresh()
        self.new()

    def load_repo(self):
        try:
            repo = Path(json.loads(CONFIG.read_text())["repo"])
            if (repo / "_config.yml").exists():
                return repo
        except (OSError, ValueError, KeyError):
            pass
        messagebox.showinfo("Setup", "Select your local techmiguel.github.io folder.")
        d = filedialog.askdirectory(title="techmiguel.github.io folder")
        if not d or not (Path(d) / "_config.yml").exists():
            messagebox.showerror("Setup", "That folder has no _config.yml.")
            sys.exit(1)
        CONFIG.write_text(json.dumps({"repo": d}))
        return Path(d)

    def style(self):
        s = ttk.Style(self)
        s.theme_use("clam")
        s.configure(".", background=BG, foreground=TEXT, fieldbackground=SURFACE, bordercolor=LINE, font=("Segoe UI", 10))
        s.configure("TButton", background=SURFACE, padding=(12, 6))
        s.map("TButton", background=[("active", LINE)], foreground=[("active", ACCENT)])
        s.configure("Accent.TButton", foreground=BG, background=ACCENT)
        s.map("Accent.TButton", background=[("active", "#7ff2ff")], foreground=[("active", BG)])
        s.configure("TLabel", foreground=MUTED, font=("Cascadia Code", 9))
        s.configure("TCheckbutton", foreground=MUTED)
        s.configure("TEntry", insertcolor=ACCENT, padding=6)

    def build(self):
        side = tk.Frame(self, bg=BG, width=260)
        side.pack(side="left", fill="y", padx=(16, 0), pady=16)
        ttk.Label(side, text="// posts").pack(anchor="w")
        self.list = tk.Listbox(side, bg=SURFACE, fg=TEXT, selectbackground=LINE, selectforeground=ACCENT,
                               highlightthickness=1, highlightcolor=LINE, highlightbackground=LINE,
                               relief="flat", font=("Cascadia Code", 9), width=34, activestyle="none")
        self.list.pack(fill="y", expand=True, pady=6)
        self.list.bind("<<ListboxSelect>>", self.open_selected)
        ttk.Button(side, text="+ new post", command=self.new).pack(fill="x")

        main = tk.Frame(self, bg=BG)
        main.pack(side="left", fill="both", expand=True, padx=16, pady=16)

        row = tk.Frame(main, bg=BG)
        row.pack(fill="x")
        self.title_var, self.date_var, self.tags_var = tk.StringVar(), tk.StringVar(), tk.StringVar()
        self.draft_var = tk.BooleanVar()
        for label, var, width, expand in (("title", self.title_var, 40, True), ("date", self.date_var, 12, False),
                                          ("tags (comma separated)", self.tags_var, 24, False)):
            f = tk.Frame(row, bg=BG)
            f.pack(side="left", fill="x", expand=expand, padx=(0, 10))
            ttk.Label(f, text=label).pack(anchor="w")
            ttk.Entry(f, textvariable=var, width=width).pack(fill="x")

        self.body = tk.Text(main, bg=SURFACE, fg=TEXT, insertbackground=ACCENT, selectbackground=LINE,
                            relief="flat", font=MONO, wrap="word", undo=True, padx=14, pady=12,
                            highlightthickness=1, highlightcolor=ACCENT, highlightbackground=LINE)
        self.body.pack(fill="both", expand=True, pady=12)

        bar = tk.Frame(main, bg=BG)
        bar.pack(fill="x")
        ttk.Button(bar, text="insert image", command=self.insert_image).pack(side="left")
        ttk.Checkbutton(bar, text="draft (not shown on site)", variable=self.draft_var).pack(side="left", padx=12)
        ttk.Button(bar, text="publish ↑", style="Accent.TButton", command=self.publish).pack(side="right")
        ttk.Button(bar, text="save", command=self.save).pack(side="right", padx=8)
        ttk.Button(bar, text="open site", command=lambda: webbrowser.open(SITE)).pack(side="right")
        self.status = ttk.Label(main, text="")
        self.status.pack(anchor="w", pady=(8, 0))

        self.bind("<Control-s>", lambda e: self.save())

    def posts_dir(self):
        d = self.repo / "_posts"
        d.mkdir(exist_ok=True)
        return d

    def refresh(self):
        self.files = sorted(self.posts_dir().glob("*.md"), reverse=True)
        self.list.delete(0, "end")
        for f in self.files:
            self.list.insert("end", f.stem)

    def new(self):
        self.path = None
        self.title_var.set("")
        self.tags_var.set("")
        self.draft_var.set(False)
        self.date_var.set(datetime.date.today().isoformat())
        self.body.delete("1.0", "end")
        self.set_status("new post")

    def open_selected(self, _):
        sel = self.list.curselection()
        if not sel:
            return
        self.path = self.files[sel[0]]
        meta, body = parse(self.path.read_text(encoding="utf-8"))
        self.title_var.set(meta["title"])
        self.tags_var.set(", ".join(meta["tags"]))
        self.draft_var.set(meta["draft"])
        self.date_var.set(self.path.name[:10])
        self.body.delete("1.0", "end")
        self.body.insert("1.0", body)
        self.set_status(str(self.path.relative_to(self.repo)))

    def save(self):
        title = self.title_var.get().strip()
        if not title:
            messagebox.showwarning("Missing title", "Write a title first.")
            return None
        try:
            date = datetime.date.fromisoformat(self.date_var.get().strip()).isoformat()
        except ValueError:
            messagebox.showwarning("Bad date", "Use YYYY-MM-DD.")
            return None
        meta = {"title": title, "tags": [t.strip() for t in self.tags_var.get().split(",") if t.strip()],
                "draft": self.draft_var.get()}
        new_path = self.posts_dir() / f"{date}-{slugify(title)}.md"
        new_path.write_text(serialize(meta, self.body.get("1.0", "end")), encoding="utf-8")
        if self.path and self.path != new_path and self.path.exists():
            self.path.unlink()
        self.path = new_path
        self.refresh()
        self.set_status(f"saved {new_path.name}")
        return new_path

    def insert_image(self):
        src = filedialog.askopenfilename(filetypes=[("Images", "*.png *.jpg *.jpeg *.gif *.webp *.svg")])
        if not src:
            return
        dest_dir = self.repo / "assets" / "img" / "posts"
        dest_dir.mkdir(parents=True, exist_ok=True)
        name = f"{slugify(self.title_var.get() or 'post')}-{slugify(Path(src).stem)}{Path(src).suffix.lower()}"
        shutil.copy2(src, dest_dir / name)
        self.body.insert("insert", f"\n![{Path(src).stem}](/assets/img/posts/{name})\n")
        self.set_status(f"image copied to assets/img/posts/{name}")

    def publish(self):
        path = self.save()
        if not path:
            return
        self.set_status("publishing…")
        self.update()
        try:
            git(self.repo, "add", "-A", "_posts", "assets/img")
            if not git(self.repo, "status", "--porcelain", "_posts", "assets/img").strip():
                self.set_status("nothing new to publish")
                return
            git(self.repo, "commit", "-m", f"post: {self.title_var.get().strip()}")
            git(self.repo, "pull", "--rebase")
            git(self.repo, "push")
        except (RuntimeError, OSError) as e:
            messagebox.showerror("Publish failed", str(e))
            self.set_status("publish failed")
            return
        self.set_status("published — live in ~1 min" + (" (as draft, hidden)" if self.draft_var.get() else ""))

    def set_status(self, text):
        self.status.configure(text=f"> {text}")


if __name__ == "__main__":
    Editor().mainloop()
