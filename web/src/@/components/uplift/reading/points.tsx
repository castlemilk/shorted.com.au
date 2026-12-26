/** Short points side by side: a name, a figure where there is one, and a line on it. */
export function Points({
  items,
}: {
  items: readonly { title: string; figure?: string; text: string }[];
}) {
  return (
    <ul className="sh-rd-cards sh-rd-cards--small">
      {items.map(({ title, figure, text }) => (
        <li key={title} className="sh-card sh-rd-block">
          <h3>{title}</h3>
          {figure && <span className="sh-rd-price">{figure}</span>}
          <p>{text}</p>
        </li>
      ))}
    </ul>
  );
}
