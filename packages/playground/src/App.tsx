import { useState } from 'react';

function App() {
	const [count, setCount] = useState(0);

	const onAdd = () => {
		setCount(count + 1);
	};

	return (
		<>
			<div>
				<a href="https://vite.dev" target="_blank">
					<img src="/vite.svg" className="logo" alt="Vite logo" />
				</a>
			</div>
			<h1>Vite + React</h1>
			<div className="card">
				<button onClick={onAdd}>count is {count}</button>
				<p>
					Edit <code>src/App.tsx</code> and save to test HMR
				</p>
			</div>
		</>
	);
}

export default App;
