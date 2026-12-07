// 테스트 전용 브라우저 흉내: window(이벤트·location), localStorage, sessionStorage.
// 앱 모듈이 불러올 때 typeof window 를 보므로, 대상 모듈을 import 하기 전에 installBrowserEnv() 를 부른다.

export class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

function define(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

export function installBrowserEnv(href = "https://byeoldori.test/home") {
  const win = new EventTarget();
  const localStorage = new MemoryStorage();
  const sessionStorage = new MemoryStorage();
  win.location = new URL(href);
  win.localStorage = localStorage;
  win.sessionStorage = sessionStorage;
  define("window", win);
  define("localStorage", localStorage);
  define("sessionStorage", sessionStorage);
  return { window: win, localStorage, sessionStorage };
}
