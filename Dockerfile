FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
ENV TZ=Asia/Jakarta
WORKDIR /app
COPY bimbel /app/bimbel
EXPOSE 8080
ENTRYPOINT ["/app/bimbel"]
