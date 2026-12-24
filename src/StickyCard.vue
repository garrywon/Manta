<script setup>
defineProps({ pinned:Boolean })
</script>

<template>
  <section class="sticky-card" :class="{pinned}">
    <div class="card-skin" aria-hidden="true"></div>
    <slot/>
  </section>
</template>

<style scoped>
/* Keep the slot's layout height while the visible surface contracts. */
.sticky-card {
  position:sticky; top:var(--dashboard-gap); z-index:2; isolation:isolate;
  width:100%; align-self:center; transition:width .32s var(--ease);
  container-type:inline-size; pointer-events:none; --ease:cubic-bezier(.22,.75,.28,1);
}
.sticky-card.pinned { width:min(96%,720px) }
.card-skin {
  position:absolute; inset:0; height:100%; z-index:-1; overflow:hidden; pointer-events:auto;
  border:1px solid var(--line); border-radius:16px; background:var(--surface);
  transition:height .32s var(--ease),background-color .28s,box-shadow .3s,backdrop-filter .28s;
}
.pinned .card-skin {
  height:62px; background:light-dark(#ffffffba,#272727ab);
  backdrop-filter:blur(20px) saturate(135%);
  box-shadow:0 6px 20px #0001,0 2px 4px #00000009;
}
</style>
