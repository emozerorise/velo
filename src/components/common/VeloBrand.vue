<template>
  <span class="inline-flex items-center gap-2.5 text-fg">
    <span class="sidebar-brand-mark" role="img" aria-label="Velo">
      <svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round">
        <path d="M9.6 15v5.2 M14.8 10.8v14.5 M20 16.2v14 M25.2 12.7v12.6 M30.4 15v5.2" />
      </svg>
    </span>
    <svg
      class="sidebar-wordmark"
      viewBox="0 0 86 35"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="3.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M3 9C6 5 8 5 8.6 10L10.5 28Q10.9 32 13 28C19 16 25 7 32 3.5" />
      <path d="M25 23C32 23 41 18.5 38 14.8C35 11.1 26 17.5 26.5 24.6C27 32 36 32 44 23C53 13 61 4 55 3.5C49 3 43 20 45 26.5C47 33 54 29 60 21" />
      <path d="M71 14.8C66 12.6 59 18.5 59 25C59 32 67 32 72 25C75.5 20 74 14 70.5 14.5C68 15 72 23 83 16.5" />
    </svg>
  </span>
</template>

<style scoped>
.sidebar-brand-mark {
  width: 33px;
  height: 33px;
  border-radius: 10px;
  color: white;
  background:
    radial-gradient(ellipse at 18% 0%, #58caff 0%, transparent 59%),
    linear-gradient(145deg, #167cff 15%, #244af2 62%, #5532cc);
  box-shadow:
    inset 0 1px 1px rgb(255 255 255 / 45%),
    inset 0 0 0 1px rgb(255 255 255 / 16%),
    inset 0 -2px 4px rgb(18 15 113 / 22%),
    0 3px 9px rgb(35 79 223 / 16%);
}
.sidebar-brand-mark svg {
  width: 100%;
  height: 100%;
}
.sidebar-wordmark {
  width: 67px;
  height: auto;
}
</style>
