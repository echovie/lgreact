// React 工作标签类型定义
export type WorkTag =
	| typeof FUNCTION_COMPONENT
	| typeof HOST_ROOT
	| typeof HOST_COMPONENT
	| typeof HOST_TEXT
	| typeof FRAGMENT
	| typeof CONTEXT_PROVIDER
	| typeof MEMO_COMPONENT;

// 函数组件: 如 function App() { return <div>Hello</div> }
export const FUNCTION_COMPONENT = 0;

// 根节点: hostRootFiber
export const HOST_ROOT = 3;

// 宿主节点: 如 <div>, <button> 等 HTML 标签
export const HOST_COMPONENT = 5;

// 宿主文本节点: <span>123</span> 中的 "123"
export const HOST_TEXT = 6;

// Fragment: <React.Fragment> 或 <>
export const FRAGMENT = 7;

// Context Provider: <ThemeContext.Provider value={theme}>
export const CONTEXT_PROVIDER = 8;

// Memo: React.memo(MyComponent)
export const MEMO_COMPONENT = 15;
