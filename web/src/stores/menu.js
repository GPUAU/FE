import { reactive, watch } from 'vue';

// 모바일 업무 메뉴 열림 상태. body.ws-menu-open 클래스로 기존 CSS가 패널을 보여 준다.
export const menuState = reactive({ open: false });

watch(() => menuState.open, open => {
  document.body.classList.toggle('ws-menu-open', open);
  if (open) document.querySelector('#workspaceSidebar a')?.focus();
});

export function toggleMenu() { menuState.open = !menuState.open; }
export function closeMenu(restore = false) {
  if (!menuState.open) return;
  menuState.open = false;
  if (restore) document.getElementById('workspaceMenuToggle')?.focus();
}
