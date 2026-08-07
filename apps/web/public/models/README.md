# EVS edge CV model assets

Place the exported **YOLOv11-nano** ONNX weights here:

```text
apps/web/public/models/yolov11-nano.onnx
```

Until this file exists, the staff scanner loads the Phase A mock detector automatically
(see `lib/cv/onnx-client.ts` + `lib/cv/detector.ts`).

Export tips (Ultralytics):

```bash
yolo export model=yolo11n.pt format=onnx imgsz=640 simplify=True
```

Map your custom class indices to EVS labels in `lib/cv/yolo-labels.ts`.
