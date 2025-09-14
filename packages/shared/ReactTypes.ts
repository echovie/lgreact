export type Type = any;
export type Key = any;
export type Ref = { current: any } | ((instance: any) => void) | null;
// React Props 类型定义 - 简化版本
export interface Props {
	// 子元素
	children?: ReactElementType | ReactElementType[] | string | number | null;

	// 样式相关
	className?: string;
	style?: Record<string, string | number>;

	// 事件处理函数
	[key: `on${string}`]: (event: any) => void;

	// 表单相关
	value?: string | number | boolean;
	checked?: boolean;
	disabled?: boolean;

	// 其他常见属性
	id?: string;
	name?: string;
	title?: string;

	[key: string]: any;
}

// React 元素类型定义
export type ElementType =
	| string // 原生 DOM 标签，如 'div', 'span', 'button'
	| ((props: any) => ReactElementType | null) // 函数组件本身
	| ReactComponentClass // 类组件本身
	| ReactContext<any> // Context组件本身
	| ReactProviderType<any> // Provider组件本身
	| symbol // FRAGMENT, Suspense 等特殊组件
	| null; // 根节点等

// React 组件类接口
export interface ReactComponentClass<P = any> {
	new (props: P): ReactComponent<P>;
	displayName?: string;
}

// React 组件实例接口
export interface ReactComponent<P = any> {
	props: P;
	state: any;
	setState(state: any, callback?: () => void): void;
	render(): ReactElementType;
}

export interface ReactElementType {
	$$typeof: symbol | number;
	type: ElementType;
	key: Key;
	props: Props;
	ref: Ref;
	__mark: string;
}

export type Action<State> = State | ((prevState: State) => State);

export type ReactContext<T> = {
	$$typeof: symbol | number;
	Provider: ReactProviderType<T> | null;
	_currentValue: T;
};

export type ReactProviderType<T> = {
	$$typeof: symbol | number;
	_context: ReactContext<T> | null;
};

export type Usable<T> = Thenable<T> | ReactContext<T>;

export interface Wakeable<Result = any> {
	then(
		onFulfill: () => Result,
		onReject: () => Result
	): void | Wakeable<Result>;
}

interface ThenableImpl<T, Result, Err> {
	then(
		onFulfill: (value: T) => Result,
		onReject: (error: Err) => Result
	): void | Wakeable<Result>;
}

interface UntrackedThenable<T, Result, Err>
	extends ThenableImpl<T, Result, Err> {
	status?: void;
}

export interface PendingThenable<T, Result, Err>
	extends ThenableImpl<T, Result, Err> {
	status: 'pending';
}

export interface FulfilledThenable<T, Result, Err>
	extends ThenableImpl<T, Result, Err> {
	status: 'fulfilled';
	value: T;
}

export interface RejectedThenable<T, Result, Err>
	extends ThenableImpl<T, Result, Err> {
	status: 'rejected';
	reason: Err;
}

export type Thenable<T, Result = void, Err = any> =
	| UntrackedThenable<T, Result, Err>
	| PendingThenable<T, Result, Err>
	| FulfilledThenable<T, Result, Err>
	| RejectedThenable<T, Result, Err>;
