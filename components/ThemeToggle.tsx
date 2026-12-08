import { Form, Link } from "@/lib/link";

export function ThemeToggle() {
  return (
    <>
      <button
        type="button"
        id="theme-toggle"
        aria-label="Toggle dark mode"
        className="rounded-lg border border-line px-2 py-1 text-xs font-semibold text-ink-soft"
        dangerouslySetInnerHTML={{ __html: "🌙" }}
      />
      <script
        dangerouslySetInnerHTML={{
          __html: `
            (function() {
              var btn = document.getElementById('theme-toggle');
              if (!btn) return;
              var root = document.getElementById('app-root');
              
              // Set initial state from localStorage or prefers-color-scheme
              try {
                var saved = localStorage.getItem('theme');
                var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                var theme = saved || (prefersDark ? 'dark' : 'light');
                if (root) root.setAttribute('data-theme', theme);
                document.documentElement.setAttribute('data-theme', theme);
                btn.textContent = theme === 'dark' ? '☀️' : '🌙';
                btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
              } catch (e) {}
              
              // Add click handler
              btn.addEventListener('click', function() {
                if (!root) return;
                var isDark = root.getAttribute('data-theme') === 'dark';
                var newTheme = isDark ? 'light' : 'dark';
                root.setAttribute('data-theme', newTheme);
                document.documentElement.setAttribute('data-theme', newTheme);
                try { localStorage.setItem('theme', newTheme); } catch (e) {}
                btn.textContent = isDark ? '🌙' : '☀️';
                btn.setAttribute('aria-label', isDark ? 'Switch to dark mode' : 'Switch to light mode');
              });
            })();
          `,
        }}
      />
    </>
  );
}