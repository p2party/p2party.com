/** The room's name in the header. */
export function RoomName({ name }: { name: string }) {
  return (
    <div className='room-name'>
      <h1 title={name}>{name}</h1>
    </div>
  );
}
