// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://flint.dev',
  redirects: {
    '/': '/en/',
  },
  integrations: [
    starlight({
      title: 'Flint',
      description: 'Lightweight frontend framework on Web Components, signals, and zero-config dev.',
      logo: { src: './src/assets/logo.svg', replacesTitle: false },
      social: {
        github: 'https://github.com/flint-fw/flint',
      },
      defaultLocale: 'en',
      locales: {
        en: { label: 'English', lang: 'en' },
        ru: { label: 'Русский', lang: 'ru' },
      },
      sidebar: [
        {
          label: 'Introduction',
          translations: { ru: 'Введение' },
          items: [
            { slug: 'introduction/why-flint' },
            { slug: 'introduction/quickstart' },
            { slug: 'introduction/philosophy' },
            { slug: 'introduction/comparison' },
          ],
        },
        {
          label: 'Core concepts',
          translations: { ru: 'Основы' },
          items: [
            { slug: 'core/signals' },
            { slug: 'core/components' },
            { slug: 'core/templates' },
            { slug: 'core/jsx' },
            { slug: 'core/composition' },
            { slug: 'core/composition-patterns' },
            { slug: 'core/dependency-injection' },
            { slug: 'core/resources' },
            { slug: 'core/error-boundaries' },
          ],
        },
        {
          label: 'Packages',
          translations: { ru: 'Пакеты' },
          items: [
            { slug: 'packages/router' },
            { slug: 'packages/forms' },
            { slug: 'packages/store' },
            { slug: 'packages/animations' },
            { slug: 'packages/utils' },
            { slug: 'packages/head' },
            { slug: 'packages/portal' },
            { slug: 'packages/testing' },
            { slug: 'packages/vite' },
          ],
        },
        {
          label: 'Recipes',
          translations: { ru: 'Рецепты' },
          items: [
            { slug: 'recipes/counter' },
            { slug: 'recipes/todo-list' },
            { slug: 'recipes/protected-routes' },
            { slug: 'recipes/forms-with-validation' },
            { slug: 'recipes/animated-list' },
            { slug: 'recipes/persisted-state' },
          ],
        },
        {
          label: 'Extensions',
          translations: { ru: 'Расширения' },
          items: [
            { slug: 'extensions/overview' },
            { slug: 'extensions/custom-directives' },
            { slug: 'extensions/custom-signals' },
            { slug: 'extensions/dependency-injection' },
            { slug: 'extensions/publishing' },
          ],
        },
        {
          label: 'API Reference',
          translations: { ru: 'Справочник API' },
          autogenerate: { directory: 'api' },
          collapsed: true,
        },
      ],
      customCss: ['./src/styles/custom.css'],
    }),
  ],
  vite: {
    ssr: {
      noExternal: ['@flint/core', '@flint/router', '@flint/forms', '@flint/store', '@flint/animations', '@flint/utils', '@flint/head', '@flint/portal'],
    },
  },
});
