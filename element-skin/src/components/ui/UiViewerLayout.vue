<template>
  <div class="ui-viewer-layout">
    <div class="ui-viewer-stage">
      <slot name="stage" />
    </div>
    <div class="ui-viewer-info">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.ui-viewer-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  min-height: 560px;
}

.ui-viewer-stage {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 560px;
  background: var(--color-background-hero-light);
  transition: background var(--motion-duration-base) ease;
}

html.dark .ui-viewer-stage {
  background: var(--color-background-hero-dark);
}

.ui-viewer-info {
  min-width: 0;
  background: var(--color-card-background);
  padding: var(--space-panel-padding);
  display: flex;
  flex-direction: column;
  min-height: 560px;
  border-left: 1px solid var(--color-border);
  position: relative;
}

@media (max-width: 768px) {
  .ui-viewer-layout {
    grid-template-columns: 1fr;
    min-height: auto;
  }

  .ui-viewer-info {
    min-height: auto;
    border-left: 0;
    border-top: 1px solid var(--color-border);
    padding: var(--space-content-padding);
  }

  .ui-viewer-stage {
    height: min(28svh, 240px);
    min-height: 0;
  }

  .ui-viewer-stage :deep(.skin-viewer-wrapper),
  .ui-viewer-stage :deep(.cape-viewer-wrapper),
  .ui-viewer-stage :deep(.skin-viewer-container),
  .ui-viewer-stage :deep(.cape-viewer-container) {
    max-width: 100%;
    max-height: 100%;
  }

  .ui-viewer-stage :deep(.skin-viewer-container) {
    display: flex;
    justify-content: center;
    align-items: center;
  }

  /* skinview3d sets inline canvas dimensions. Fit its original aspect ratio to the stage. */
  .ui-viewer-stage :deep(canvas) {
    width: auto !important;
    height: auto !important;
    max-width: 100%;
    max-height: 100%;
  }

  .ui-viewer-stage :deep(.el-empty) {
    --el-empty-padding: 0;
    --el-empty-image-width: min(14svh, 120px);
    --el-empty-description-margin-top: 8px;
  }
}
</style>
