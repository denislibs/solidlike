Сделано:                                          
  - Этап 1: Core — signals/derived/effect, html     
  template, FlintElement, ref, input, output. ✅    
  - Этап 2: Stdlib — utility-сигналы и хелперы (по  
  git-логу — feat/stage-2). ✅                      
  - Этап 3: Router — @flint/router: guards, lazy,   
  nested children, isPending. ✅                    
  - Этап 4: Angular-style syntax — декоратор        
  @Component, конфиг через объект, провайдеры. ✅
  - Этап 5: Hierarchical DI — у каждого компонента  
  свой Injector, parent-chain через inject(). Без 
  отдельных useContext()/provide(), всё             
  унифицировано через inject(). ✅     
  - Этап 6: Forms — @flint/forms:                   
  FormControl/FormGroup/FormArray, валидаторы,
  valibot-адаптер, <form-field>. ✅                 
   
  В плане (не начато):                              
              
  - Этап 7: SSR + гидрация. Зрелая, но непростая    
  фича. renderToString(component), hydrate(root, 
  component), single-source-of-truth между сервером 
  и клиентом, сериализация стейта. Открытый вопрос:
  full hydration vs islands vs resumability
  (Qwik-style).
  - Этап 8: Streaming + async data.
  resource(fetcher) — мы уже его добавили вне       
  очереди, но в спеке этапа предусмотрено больше:
  renderToStream(component) (потоковый SSR с        
  Suspense-границами) и Suspense-аналог. Зависит от
  Этапа 7.                    
  - Этап 9: Dev tooling. Расширение DevTools (дерево
   компонентов, граф сигналов, time-travel), HMR    
  (если будет dev-сервер на 7-м), dev-only
  варнинги/трассировки.                             
              
  Что мы делали последние сессии вне порядка (но    
  честно вписывается):
  - resource() — частично закрывает Этап 8.         
  - subscribe immediate, untrack, multi-hole
  class/style, error boundary, AbortSignal, 
  auto-cleanup — догоняют Stage 1 Core где были     
  дыры.                                        
                                                    
  Прагматичный совет — следующим брать Этап 7 (SSR),
   потому что он разблокирует 8 (стриминг) и        
  частично 9 (HMR требует dev-сервер из 7). Это
  самый дорогой этап в роадмапе (открытые           
  архитектурные вопросы), поэтому его стоит начать с
   brainstorming — выбрать модель гидрации, прежде
  чем писать код.

  Хотите начать обсуждать спек 7-го?                
   
✻ Crunched for 1m 22s · 1 shell still running       
                                                
❯ что еще до сср можно добавить стейдж какой какие  
  варианты есть?                                    
                                                    
⏺ Вот варианты «между текущим состоянием и SSR» — по
   убыванию практической ценности для шопа:         
                                                    
  A. Dev-сервер с HMR. Сейчас каждое изменение →    
  ручной reload, состояние теряется. Полноценный HMR
   для Web Components сложнее, чем для React (custom
   element с реактивным стейтом не пересоздать без
  анмаунта), но Vite-style с module-replacement +
  сохранением сигналов — реалистично. Это ускорило
  бы все будущие этапы.

  B. TS-плагин для типизации .foo=${value} и        
  @event=${...}. Самая частая «тихая» ошибка в шопе
  — передал null в input<string>, узнал в рантайме. 
  Плагин на TS Language Service, либо vite-plugin
  для подсветки. Дорогой по времени, но ROI огромный
   для всего остального.

  C. @flint/store или signal.persisted(). Сейчас    
  CartService руками собирает refresh-через-API.
  Базовые примитивы: persisted(signal, { storage:   
  'local', key }), derivedAsync (чуть слабее
  resource), undo/redo. Маленькое, но приятное.

  D. @flint/testing. Утилиты для unit-тестов        
  компонентов: mount(Component, { props }),
  flushEffects(), моки сигналов/инжекторов. Сейчас  
  это всё пишется вручную — мы в core/test делали
  flushMicrotasks(), ставили счётчики. Среднего
  размера.

  E. CLI + бандлер пресет. flint create, flint      
  build, единый esbuild/rolldown пресет. Уберёт
  boilerplate из examples/shop/scripts/dev.mjs.     
  Маленькое.  
                              
  F. Animations / transitions. Router уже использует
   View Transitions API, но нет общего примитива
  (<flint-transition>, FLIP для списков). Шоп от    
  него выиграет немного.
                              
  Моя рекомендация — A (HMR/dev-сервер). Он         
  убыстряет все следующие этапы, и в шопе у нас уже
  есть свой scripts/dev.mjs, который можно          
  эволюционировать. SSR в этап 7 — естественное
  продолжение dev-сервера (тот же Node-процесс умеет
   рендерить в строку). Если выберете A — сразу
  вырастаем в направлении 7-го. Альтернативно B даст
   самый большой DX-буст на повседневной работе, но
  это автономная задача.

  Какой берём?  








   Хороший момент чтобы сделать инвентаризацию. Что у
   нас есть и что критично для продакшена:
                                                    
  Уже на роадмапе (запланировано)                   
                                                    
  - Этап 10 — Vite + HMR                            
  - Этап 11 — SSR             
  - Этап 12 — Streaming SSR / hydration
  - Этап 13 — DevTools                              
   
  Чего реально не хватает для production            
              
  P0 — без этого продакшен-приложение не построить  
              
  1. <flint-portal> / Teleport                      
  Модалки, тултипы, dropdown'ы должны рендериться в
  document.body, а не внутри родителя (z-index,     
  overflow:hidden обрезает). Сейчас приходится
  хакать вручную.                                   
              
  2. Head/SEO manager (@flint/head)                 
  <title>, <meta>, OpenGraph, JSON-LD. Без этого SSR
   (этап 11) бесполезен — поисковики не увидят      
  правильных мета-тегов. Должен уметь мержить
  значения от разных компонентов вверх по дереву.   
              
  3. A11y-примитивы (@flint/a11y или часть core)    
  - focus trap (для модалок)
  - live regions (aria-live для тостов/уведомлений) 
  - visually hidden helper                         
  - restore focus on unmount                        
  Сейчас в shop'е для focus trap нужно писать
  вручную, а это типовая задача.                    
                                                    
  4. <flint-suspense> / Error boundary как          
  компоненты                                        
  У нас есть resource() и error boundary в render(),
   но как декларативные компоненты их пока нет. Это 
  важно для SSR streaming.
                                                    
  5. i18n (@flint/i18n)                             
  Реактивный signal текущей локали + t() функция +
  ленивая загрузка переводов. Большинство           
  продакшен-приложений мультиязычны.
                                                    
  P1 — сильно повысят value для пользователей       
                              
  6. Data layer (@flint/query)                      
  Это самое большое отсутствующее звено. Аналог
  TanStack Query / SWR — кеширование, инвалидация,  
  optimistic updates, refetch on focus. У нас есть
  resource(), но это голый примитив. Production     
  app'ы тратят кучу кода на ручное управление
  состоянием запросов.        

  7. CLI / scaffolding (create-flint-app)           
  Без этого entry barrier очень высокий. Шаблоны:
  minimal, with-router, full-stack-ssr.             
              
  8. Скоупированные стили                           
  Сейчас shadow:'none' + Tailwind global.
  Альтернатива — встроенный CSS-in-JS или поддержка 
  <style scoped> через компилятор (требует Vite
  plugin'а от Этапа 10). Можно отложить.            
              
  9. Service Worker / PWA helper                    
  Регистрация SW, прекеш, обновление через signal
  hasUpdate. Отдельный пакет @flint/pwa.            
              
  10. Форм-валидация со схемами                     
  В shop мы уже подключаем valibot — можно сделать
  @flint/forms интеграцию: useForm({ schema }) сам  
  строит errors signal'ы. Это маленький слой поверх
  существующего forms.                              
              
  P2 — полезно, но можно жить без этого             
   
  - Type-safe маршруты (генерация типов из конфига  
  роутера)    
  - Codemods для миграций                           
  - Storybook-like component explorer
  - WebSocket/realtime helpers (для колаборативных
  фич)                                              
  - Module federation / micro-frontends
                                                    
  ---         
  Моя рекомендация            
                                                    
  Перед SSR (этап 11) добавил бы 2 коротких этапа,
  которые без SSR делать сложнее:                   
              
  - Этап 10b: @flint/portal + @flint/head +         
  a11y-хелперы — маленькие точечные пакеты, ~1 день
  - Этап 11.5: <flint-suspense> /                   
  <flint-error-boundary> как компоненты — нужны для 
  streaming SSR               
                                                    
  После SSR — самое жирное:                         
  - @flint/query — это единственное, что реально
  сравнивает фреймворк с React+TanStack Query или   
  Vue+Pinia Colada                               
  - create-flint-app — без CLI никто не попробует   
  фреймворк                                      
                                                    
  Что думаете? Хотите, чтобы я расширил роадмап с
  этими пунктами, или начнём с конкретного —        
  например @flint/portal + @flint/head маленьким
  этапом, чтобы расчистить дорогу к SSR?  