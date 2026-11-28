<template>
  <el-alert
    v-if="uri"
    type="info"
    :closable="false"
    show-icon
    title="请在身份提供方添加 Redirect URI"
  >
    <CopyValue label="Redirect URI" :value="uri" size="small" />
  </el-alert>
</template>

<script setup lang="ts">
import CopyValue from '@/components/common/CopyValue.vue'

defineProps<{ uri: string }>()
</script>
