#version 450 core
layout(location=0) in vec2 point;
layout(location=1) in vec4 paint;
layout(location=2) in vec4 rowX;
layout(location=3) in vec4 rowY;
layout(location=0) out vec4 color;
void main() {
    precise vec2 uv = vec2(rowX.x * point.x + rowX.y * point.y + rowX.z,
                           rowY.x * point.x + rowY.y * point.y + rowY.z);
    gl_Position = vec4(floor(uv * 8.0 + 0.5) * 0.125, 0.0, 1.0);
    color = paint;
}
