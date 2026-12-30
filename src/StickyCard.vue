<script setup>
defineProps({ pinned:Boolean })
</script>

<template>
  <section class="sticky-card" :class="{pinned}">
    <div class="card-skin" :class="{'cursor-glow':pinned}" aria-hidden="true"></div>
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
  height:62px; background:var(--glass-sheen),var(--glass-color); border-color:transparent;
  backdrop-filter:var(--glass-filter);
  box-shadow:var(--glass-shadow);
}
</style>
