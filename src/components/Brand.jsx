import { brandName } from '../brand'
export default function Brand() {
  return (
    <span className="brand">
      <img src="/favicon.svg" width="38" height="38" alt="" />
      <span>{brandName}</span>
    </span>
  )
}
