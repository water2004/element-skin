<template>
  <UiDialog
    v-model="visible"
    title="从外部皮肤站导入角色"
    class="dialog-ygg-import"
    :busy="loading"
    :dirty="dirty"
  >
    <div v-if="step === 'input'">
      <el-form label-position="top" :disabled="loading" @submit.prevent="next">
        <el-form-item label="Yggdrasil API 地址">
          <el-input v-model="apiUrl" placeholder="https://skin.example.com/api/yggdrasil" />
          <div class="form-tip">通常以 /api/yggdrasil 结尾</div>
        </el-form-item>
        <el-form-item label="邮箱/角色名">
          <el-input v-model="username" placeholder="外部皮肤站的邮箱或角色名" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input
            v-model="password"
            type="password"
            show-password
            placeholder="外部皮肤站的登录密码"
          />
        </el-form-item>
      </el-form>
    </div>

    <div v-else-if="step === 'select'">
      <p class="mb-4">请选择要导入的角色：</p>
      <el-checkbox-group
        v-model="selectedProfiles"
        :disabled="loading"
        class="flex w-full flex-col gap-3"
      >
        <UiOptionCard
          v-for="profile in profiles"
          :key="profile.id"
          as="ElCheckbox"
          :value="profile.id"
          border
        >
          <div class="ui-option-card__info">
            <span class="ui-option-card__title">{{ profile.name }}</span>
            <span class="ui-option-card__subtitle">{{ formatUUID(profile.id) }}</span>
          </div>
        </UiOptionCard>
      </el-checkbox-group>
    </div>

    <template #footer="{ requestClose }">
      <div class="dialog-footer">
        <el-button :disabled="loading" @click="requestClose">取消</el-button>
        <el-button v-if="step === 'input'" type="primary" :loading="loading" @click="next">
          下一步
        </el-button>
        <UiButton
          hover-effect
          variant="primary"
          v-else
          :loading="loading"
          :disabled="selectedProfiles.length === 0"
          @click="confirm"
        >
          确认导入
        </UiButton>
      </div>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import UiButton from '@/components/ui/UiButton.vue'
import { formatUUID } from '@/utils/format'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiOptionCard from '@/components/ui/UiOptionCard.vue'

const visible = defineModel<boolean>('visible', { required: true })
const apiUrl = defineModel<string>('apiUrl', { required: true })
const username = defineModel<string>('username', { required: true })
const password = defineModel<string>('password', { required: true })
const selectedProfiles = defineModel<string[]>('selectedProfiles', { required: true })

const props = defineProps<{
  step: 'input' | 'select'
  profiles: Array<{ id: string; name: string }>
  loading: boolean
  dirty: boolean
}>()

const emit = defineEmits<{
  next: []
  confirm: []
}>()

function next() {
  if (!props.loading) emit('next')
}
function confirm() {
  if (!props.loading && selectedProfiles.value.length) emit('confirm')
}
</script>
