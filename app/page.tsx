import Link from "next/link";

export default function Home() {
  return (
    <main style={{ padding: 32 }}>
      <h1>Polza — тестовое задание</h1>
      <p>
        <Link href="/companies">Перейти к списку компаний →</Link>
      </p>
    </main>
  );
}
