# CloudLab-KubeOVN — マルチクラウド基盤学習プラットフォーム

[中文](README.md) · [English](README.en.md)

**Kube-OVN** を中心に、オープンソースだけで AWS / OCI / Azure / GCP のクラウドネットワークとクラウドネイティブ基盤をローカルで学習します。**クラウドアカウント不要・費用ゼロ。**

> ⚠️ 本プロジェクトは Amazon Web Services、Oracle、Microsoft、Google とは無関係です。クラウド事業者名は概念の対応を説明するためだけに使用しています。ローカル実装はすべて**学習用の同等物**であり、事業者の API とは互換性がありません。

## 実行モード

| モード | 内容 | 状態 |
| --- | --- | --- |
| A. ブラウザシミュレーション | GitHub Pages / `npm run dev`。ルーティング、SG、NACL、NAT、パケット経路をブラウザ内で計算。**SIMULATION** 表示 | ✅ 実装済み（Phase 1） |
| B. ローカル実環境 | Windows ワンクリックで Hyper-V VM + kubeadm + Kube-OVN を構築。**LIVE LAB** 表示 | 🟡 スクリプトとマニフェストは作成済み、**実機でのエンドツーエンド検証は未実施**。Go バックエンドは未実装 |
| C. ハイブリッド | ブラウザで設計 → Plan / Diff → 確認 → Apply → Verify → Rollback / Destroy | ⏳ Phase 2 |

詳細は [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) を参照してください。

```bash
npm ci
npm run dev
```

```powershell
.\Check-Environment.ps1
.\Install-CloudLab.ps1
.\Start-CloudLab.bat
```

講座本文は現在中国語のみです（UI は中国語・英語・日本語に対応）。ライセンス: [Apache-2.0](LICENSE)。
