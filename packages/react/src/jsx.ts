import { REACT_ELEMENT_TYPE, REACT_FRAGMENT_TYPE } from 'shared';
import type {
	Type,
	Key,
	Ref,
	Props,
	ReactElementType,
	ElementType
} from 'shared';

// ReactElement
const ReactElement = function (
	type: Type,
	key: Key,
	ref: Ref,
	props: Props
): ReactElementType {
	const element = {
		$$typeof: REACT_ELEMENT_TYPE,
		type,
		key,
		ref,
		props,
		__mark: 'Echo'
	};
	return element;
};

export function isValidElement(object: any) {
	return (
		typeof object === 'object' &&
		object !== null &&
		object.$$typeof === REACT_ELEMENT_TYPE
	);
}

// 用于创建 React 元素对象
// https://babeljs.io/repl#?browsers=defaults%2C%20not%20ie%2011%2C%20not%20ie_mob%2011&build=&builtIns=false&corejs=3.42&spec=false&loose=false&code_lz=FAYwNghgzlAEDCkbwPYFsAOsCmAPALtgHYAmcASthCPgHSqYpHH6wDewssATsSdtwAUASnacuPbPgCu3IrAA8JAJYA3AHwALbQoD0KjQG5xAX2BngAM2lEayprACCGDCLETJMuYoNad-tXVzYFAmKFZHWABeH0DtTT1fYxAw1gAhaMVEaCgGLF11ZNSETIVnfMKQoA&forceAllTransforms=false&modules=false&shippedProposals=false&evaluate=false&fileSize=false&timeTravel=false&sourceType=module&lineWrap=true&presets=env%2Creact%2Cstage-2&prettier=false&targets=&version=7.28.1&externalPlugins=&assumptions=%7B%7D
// class ClassComp extends React.Component {
//   render() {
//     return <div>hhh</div>;
//   }
// }

// function App() {
//     return <div>hhh</div>
// }

// const A = <div>hhh</div>;
// const B = <ClassComp />;
// const C = <App />;
export const createElement = (
	type: ElementType, // 元素类型（原生组件为原生标签，函数/类组件为自身）
	config: any, // 配置对象，包含 props、key、ref 等
	...maybeChildren: any // config 之后的所有参数都作为子元素
) => {
	let key: Key = null; // 用于列表渲染时唯一标识元素
	const props: Props = {}; // 存储传递给元素的属性
	let ref: Ref = null; // 用于获取底层 DOM 节点或组件实例的引用

	// 从 config 中提取 key、ref 以及其他属性
	for (const prop in config) {
		const val = config[prop];
		if (prop === 'key') {
			if (val !== undefined) {
				key = '' + val; // 如果有 key，将其转为字符串
			}
			continue;
		}
		if (prop === 'ref') {
			if (val !== undefined) {
				ref = val; // 如果有 ref，赋值给 ref
			}
			continue;
		}
		if ({}.hasOwnProperty.call(config, prop)) {
			props[prop] = val; // 其他属性都加入 props
		}
	}
	// 处理子元素参数
	const maybeChildrenLength = maybeChildren.length;
	if (maybeChildrenLength) {
		if (maybeChildrenLength === 1) {
			props.children = maybeChildren[0]; // 只有一个子元素时，直接赋值
		} else {
			props.children = maybeChildren; // 多个子元素时，作为数组赋值
		}
	}
	// 返回一个 React 元素对象
	return ReactElement(type, key, ref, props);
};

export const Fragment = REACT_FRAGMENT_TYPE;

export const jsx = (type: ElementType, config: any, maybeKey: any) => {
	let key: Key = null;
	const props: Props = {};
	let ref: Ref = null;

	if (maybeKey !== undefined) {
		key = '' + maybeKey;
	}

	for (const prop in config) {
		const val = config[prop];
		if (prop === 'key') {
			if (val !== undefined) {
				key = '' + val;
			}
			continue;
		}
		if (prop === 'ref') {
			if (val !== undefined) {
				ref = val;
			}
			continue;
		}
		if ({}.hasOwnProperty.call(config, prop)) {
			props[prop] = val;
		}

		// 处理 子元素已经通过 Babel 的转换包含在 config 对象中了，所以不需要像 createElement 那样单独处理 maybeChildren 参数。
	}

	return ReactElement(type, key, ref, props);
};

export const jsxDEV = jsx;
