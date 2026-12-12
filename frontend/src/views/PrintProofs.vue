<template>
  <section class="page">
    <header class="page-head">
      <div><h2>印制校样</h2><p class="page-desc">登记校样、核对印制范围并签发考生版。</p></div>
    </header>
    <p class="edition-strip" data-testid="proof-edition" aria-live="polite">
      <span class="edition-chip">本次印次 {{ editionInfo?.edition ?? '…' }}</span>
      <span v-if="editionInfo?.publicPrefix">交付目录 {{ editionInfo.publicPrefix }}</span>
      <span v-if="editionInfo?.publishedAt">签发时间 {{ formatTime(editionInfo.publishedAt) }}</span>
    </p>
    <form class="filter-bar" @submit.prevent="register">
      <label class="filter-item">试卷号<input v-model.trim="draft.paper" required></label>
      <label class="filter-item">题号<input v-model.trim="draft.number" required></label>
      <label class="filter-item">用途
        <select v-model="draft.audience"><option>考生</option><option>内部</option></select>
      </label>
      <label class="filter-item">校样正文<textarea v-model="draft.body" required /></label>
      <label class="filter-item">内部备注<input v-model="draft.note"></label>
      <button class="btn primary" type="submit">登记校样</button>
    </form>
    <p v-if="message" role="status">{{ message }}</p>
    <div class="table-scroll"><table class="data-table">
      <thead><tr><th>试卷号</th><th>题号</th><th>用途</th><th>校样预览</th><th>内部备注</th><th>状态</th><th>办理</th></tr></thead>
      <tbody>
        <tr v-for="proof in proofs" :key="proof.id">
          <td>{{ proof.paper }}</td><td>{{ proof.number }}</td><td>{{ proof.audience }}</td>
          <td><div aria-label="校样预览" v-html="proofHTML(proof.body)" /></td>
          <td>{{ proof.note }}</td><td>{{ proof.status }}</td>
          <td><button type="button" class="btn" @click="decide(proof.id, '准印')">准印</button>
            <button type="button" class="btn" @click="decide(proof.id, '退回')">退回</button></td>
        </tr>
        <tr v-if="!proofs.length"><td colspan="7">暂无校样</td></tr>
      </tbody>
    </table></div>
    <form class="filter-bar" @submit.prevent="issue">
      <label class="filter-item">签发试卷号
        <select v-model="issuePaper" required><option disabled value="">选择试卷</option><option v-for="paper in papers" :key="paper">{{ paper }}</option></select>
      </label>
      <button class="btn" type="submit" :disabled="!available.length">下载考生校样</button>
      <p aria-live="polite">{{ available.length }} 题可签发</p>
    </form>
    <div class="maintenance-slot">
      <button type="button" class="btn ghost" data-testid="maintenance-diag" @click="runDiagnostic">
        维护自检：触发一次本印次脚本报错
      </button>
      <span v-if="diagHint" role="status">{{ diagHint }}</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { proofHTML } from '@/proof/content'
import { listProofs, markProof, registerProof } from '@/proof/records'
import type { ProofInput, ProofStatus } from '@/proof/records'
import { downloadPrintDocument, printableProofs } from '@/proof/printing'
import { triggerProofDiagnostic } from '@/proof/diagnostic'
import { editionInfo } from '@/edition/runtime'

const draft = reactive<ProofInput>({ paper: '', number: '', body: '', audience: '考生', note: '' })
const proofs = ref(listProofs())
const message = ref('')
const diagHint = ref('')
const issuePaper = ref('')
const papers = computed(() => Array.from(new Set(proofs.value.map(proof => proof.paper))))
const available = computed(() => printableProofs(proofs.value, issuePaper.value))

function formatTime(value?: string): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function register(): void {
  try {
    const proof = registerProof(draft)
    proofs.value = listProofs()
    issuePaper.value = proof.paper
    draft.number = ''
    draft.body = ''
    draft.note = ''
    message.value = '校样已登记'
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

function decide(id: string, status: Exclude<ProofStatus, '待校'>): void {
  markProof(id, status)
  proofs.value = listProofs()
  message.value = `校样已${status}`
}

function issue(): void {
  const latest = listProofs()
  if (!printableProofs(latest, issuePaper.value).length) {
    proofs.value = latest
    message.value = '当前试卷没有可签发考生校样'
    return
  }
  downloadPrintDocument(latest, issuePaper.value)
  message.value = '已下载考生校样'
}

// 延迟到事件处理之外抛出，使浏览器产生未捕获错误并在报错栈中给出
// 本印次发布脚本的精确行、列，供维护端按回执定位源码。
function runDiagnostic(): void {
  diagHint.value = '已触发自检报错，请在浏览器控制台查看 assets 脚本坐标并交维护定位'
  const edition = editionInfo.value?.edition ?? 'UNKNOWN'
  setTimeout(() => triggerProofDiagnostic(edition), 0)
}
</script>
