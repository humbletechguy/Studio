-- Preserve the original styles and permit seven additional handwriting faces.
alter table public.studio_pen_preferences
  drop constraint studio_pen_preferences_font_check,
  add constraint studio_pen_preferences_font_check
  check (font in ('hand','script','print','kalam','caveat','patrick','architect','dancing','marker','indie'));
