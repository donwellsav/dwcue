<template>
  <div id="Deghost" :style="deghostStyle">
    <InfoCircle :config="config" :info="info" class="info" />
    <div ref="particleTarget" :id="particleTargetId" class="particles" />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import InfoCircle from './InfoCircle.vue'

const props = defineProps({
  config: Object,
  info: Object,
  passive: { type: Boolean, default: false },
  ownerDocument: { type: Object, default: null },
  canvasWidth: Number,
  canvasHeight: Number
})

const particleTarget = ref(null)
let particleWindow
let particlesScriptWindow
let particlesScriptPromise

function loadParticlesScript(view) {
  if (view.particlesJS) return Promise.resolve()
  if (particlesScriptPromise && particlesScriptWindow === view) return particlesScriptPromise
  particlesScriptWindow = view

  particlesScriptPromise = new Promise((resolve, reject) => {
    const page = view.document
    const source = new URL('./assets/testcards/particles.js', page.baseURI).href
    const existing = page.querySelector(`script[src="${source}"]`)
    const script = existing ?? page.createElement('script')

    const handleLoad = () => {
      if (view.particlesJS) resolve()
      else reject(new Error('particles.js loaded without registering particlesJS'))
    }
    const handleError = () => reject(new Error('Unable to load particles.js'))

    script.addEventListener('load', handleLoad, { once: true })
    script.addEventListener('error', handleError, { once: true })

    if (!existing) {
      script.src = source
      script.async = true
      page.head.appendChild(script)
    }
  })

  return particlesScriptPromise
}

const particleTargetId = `particles-js${useId().replaceAll(':', '-')}`
const deghostStyle = computed(() => ({
  animationDuration: `${Math.abs(15 - props.config.deghost.speed)}s`
}))
const particlesConfig = computed(() => ({
  particles: {
    number: {
      value: props.config.deghost.density,
      density: {
        enable: true,
        value_area: 1000
      }
    },
    color: {
      value: '#ffffff'
    },
    shape: {
      type: 'circle',
      stroke: {
        width: 5,
        color: '#000000'
      }
    },
    opacity: {
      value: 1.0,
      random: false,
      anim: {
        enable: false,
        speed: 1,
        opacity_min: 0.1,
        sync: false
      }
    },
    size: {
      value: 8,
      random: false,
      anim: {
        enable: false,
        speed: 80,
        size_min: 0.1,
        sync: false
      }
    },
    line_linked: {
      enable: true,
      distance: 200,
      color: '#000',
      opacity: 1.0,
      width: 2
    },
    move: {
      enable: !props.passive,
      speed: props.config.deghost.speed,
      direction: 'none',
      random: true,
      straight: false,
      out_mode: 'out',
      bounce: false
    }
  },
  interactivity: {
    detect_on: 'canvas',
    events: {
      onclick: {
        enable: false,
        mode: 'push'
      },
      onhover: {
        enable: false
      },
      resize: true
    }
  },
  retina_detect: true
}))

let mounted = false
let renderGeneration = 0

function findParticleEntryIndex() {
  if (!Array.isArray(particleWindow?.pJSDom)) return -1
  return particleWindow.pJSDom.findIndex((entry) => (
    entry?.pJS?.canvas?.el?.parentElement?.id === particleTargetId
  ))
}

function destroyParticles() {
  const index = findParticleEntryIndex()
  if (index < 0) return

  const entry = particleWindow.pJSDom[index]
  entry.pJS.fn.vendors.destroypJS()
  particleWindow.pJSDom.splice(index, 1)
}

async function renderParticles() {
  if (!mounted) return
  const generation = ++renderGeneration
  destroyParticles()

  try {
    await nextTick()
    const view = particleTarget.value?.ownerDocument.defaultView
    if (!view || !mounted || generation !== renderGeneration) return
    await loadParticlesScript(view)
    if (!mounted || generation !== renderGeneration || particleTarget.value?.ownerDocument.defaultView !== view) return
    particleWindow = view
    view.particlesJS(particleTargetId, particlesConfig.value)
  } catch (error) {
    console.error('Unable to initialize Deghost particles', error)
  }
}

watch(
  () => [
    props.config.deghost.density,
    props.config.deghost.speed,
    props.passive, props.ownerDocument, props.canvasWidth, props.canvasHeight
  ],
  renderParticles
)

onMounted(() => {
  mounted = true
  renderParticles()
})

onBeforeUnmount(() => {
  mounted = false
  renderGeneration += 1
  destroyParticles()
})
</script>

<style scoped>
.info {
  animation: circle 20s linear infinite;
}

@keyframes circle {
  0% {
    transform: rotate(0deg) translate(-100%) rotate(0deg);
  }
  100% {
    transform: rotate(360deg) translate(-100%) rotate(-360deg);
  }
}

#Deghost {
  overflow: hidden;
  background: #000;
  height: 100%;
  width: 100%;
  color: white;
  animation-name: backgroundColorPalette;
  animation-duration: 5s;
  animation-iteration-count: infinite;
  animation-direction: normal;
  animation-timing-function: linear;
}

.particles {
  height: 100%;
  width: 100%;
}

@keyframes backgroundColorPalette {
  0% { background: hsl(0deg 100% 50%); }
  8.333% { background: hsl(30deg 100% 50%); }
  16.667% { background: hsl(60deg 100% 50%); }
  25% { background: hsl(90deg 100% 50%); }
  33.333% { background: hsl(120deg 100% 50%); }
  41.667% { background: hsl(150deg 100% 50%); }
  50% { background: hsl(180deg 100% 50%); }
  58.333% { background: hsl(210deg 100% 50%); }
  66.667% { background: hsl(240deg 100% 50%); }
  75% { background: hsl(270deg 100% 50%); }
  83.333% { background: hsl(300deg 100% 50%); }
  91.667% { background: hsl(330deg 100% 50%); }
  100% { background: hsl(360deg 100% 50%); }
}
</style>
