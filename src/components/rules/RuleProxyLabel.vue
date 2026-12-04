<template>
  <div class="proxy-chain-scroll">
    <div class="proxy-chain-path">
      <span class="proxy-chain-node">PROXY</span>
    </div>
  </div>
</template>

<style scoped>
.proxy-chain-scroll {
  flex-shrink: 1;
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 2px;
}

.proxy-chain-path {
  display: inline-flex;
  min-width: max-content;
  align-items: center;
  border-radius: 9999px;
  background-color: color-mix(in srgb, var(--color-base-content) 4%, transparent);
  padding: 2px;
  gap: 0;
}

.proxy-chain-node {
  flex-shrink: 0;
  padding: 1px 10px;
  border-radius: 9999px;
  font-size: 0.75rem;
  line-height: 1.25rem;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.32, 0.72, 0, 1);
  white-space: nowrap;
}

.proxy-chain-node:hover {
  background-color: color-mix(in srgb, var(--color-base-content) 8%, transparent);
}
</style>
