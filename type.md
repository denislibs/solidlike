Что реально не хватает                            
                                         
  Запланировано в roadmap (этапы 6-8)               
                                                    
  - SSR + гидрация — production без этого выглядит  
  плохо: пустая страница до загрузки JS, нет SEO.
  - resource() — async-сигнал с встроенными         
  loading/error/data. Заменил бы ручную state-машину
   типа той что я писал в ProductRepository для
  каждого API endpoint'а в реальном app. Самая      
  больная точка СЕЙЧАС.
  - DevTools — отлаживать граф сигналов/эффектов без
   devtools мучительно.                             
   
  Не в roadmap, но болит на практике                
              
  Column 1: 🔴                                      
  Что: Error boundaries
  Зачем: Сейчас throw в render крашит весь app.     
  Нужен                
    <error-boundary fallback> оборачивающий
    поддерево.                                      
  ────────────────────────────────────────
  Column 1: 🔴                                      
  Что: CSS в light DOM
  Зачем: В shop'е пришлось делать shadow:'none'     
  чтобы       
    Tailwind работал, и теперь CSS течёт. Нужен
    css.scoped() который автоматически добавляет
    attribute-scope или хеш-классы.
  ────────────────────────────────────────
  Column 1: 🟡                                      
  Что: Forms helper
  Зачем: Половина checkout-page — это @input=${...} 
  +           
    .value=${...} per field. bind('field') или
  form()
     утилита убрала бы 100 строк.
  ────────────────────────────────────────
  Column 1: 🟡                                      
  Что: Persisted signal
  Зачем: Каждый сервис в shop'е делает свой         
    localStorage dance через Storage + effect.
    persistedSignal('key', default) примитив
    очевиден.
  ────────────────────────────────────────
  Column 1: 🟡                                      
  Что: Тестинг-утилиты
  Зачем: Чтобы тестировать компонент извне нужно    
    пилить happy-dom руками. @flint/testing с
    mount(Component, { props }) + fireEvent решил
  бы.
  ────────────────────────────────────────
  Column 1: 🟢                                      
  Что: Build/dev tooling
  Зачем: flint dev с HMR. Сейчас каждый пример имеет
              
    свой esbuild script. Просто пакет с конфигом —
  не
     сам бандлер.
  ────────────────────────────────────────
  Column 1: 🟢                                      
  Что: Animations API
  Зачем: View transitions в роутере есть, но нет    
    per-component enter/leave (modals, lists).
  ────────────────────────────────────────
  Column 1: 🟢                                      
  Что: A11y helpers
  Зачем: Focus trap, ARIA live regions, focus       
  restore     
    at navigation — userland сейчас.     
  ────────────────────────────────────────
  Column 1: 🟢                                      
  Что: Type-safe routes
  Зачем: router.push('/post/' + id) stringly-typed. 
    Можно сгенерить типы из routes config.
                                         
  Микро-болячки (раскопал пока писал shop)          
   
  - Repository.load() no-op если status=ready → нет 
  встроенного "force-reload". Реальное API нужно
  периодически рефрешить.                           
  - customElements.define через queueMicrotask в
  декораторе создаёт race в edge-cases. Уже частично
   починено через importNode. Возможно стоит сделать
   define синхронным с инвестиром в happy-dom       
  тестах.     
  - В attributeChangedCallback есть workaround для
  pre-upgrade attrs (Stage 4 fix), но               
  property-binding race разный — починено через
  importNode. Связно, но сложно объяснить           
  пользователю.
  - Нет cleanup() примитива для регистрации
  dispose-callback'ов внутри effect/derived/сервисов
   вне Component.
                                                    
  Моя приоритезация                                 
                                         
  Если бы выбирал следующий этап (не из заданного   
  roadmap'a): 
                                                    
  Stage 6 как было — SSR. Это самое дорогое и       
  фундаментальное, всё остальное лучше делать когда
  модель «один компонент работает на двух средах»   
  уже стабильна.
                                         
  Альтернатива — Stage 5.5 (мини-stage) перед SSR:  
  error-boundaries + resource() + css.scoped() +
  persistedSignal + cleanup(). Это мелкие штуки     
  которые набираются на ~2 КБ кода каждая и каждая
  закрывает реальный pain. Можно за неделю сделать
  пакет «stdlib эссенциалов».

  Что скажешь — двигаем сразу к SSR или сначала     
  закроем 2-3 наиболее болезненных пробела?